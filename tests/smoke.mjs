import { chromium } from 'playwright-core'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const temp = mkdtempSync(join(tmpdir(), 'daily-'))
const y4m = join(temp, 'sample.y4m')
const img = 'public/coast.jpg'
const url = process.env.TEST_URL || 'http://localhost:3000/'
const errors = []
let browser, page
try {
  execFileSync('ffmpeg', [
    '-loglevel',
    'error',
    '-i',
    img,
    '-vf',
    'scale=720:720',
    '-pix_fmt',
    'yuv420p',
    y4m,
  ])
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || '/usr/bin/chromium',
    args: [
      '--use-fake-device-for-media-stream',
      '--use-file-for-fake-video-capture=' + y4m,
      '--enable-unsafe-swiftshader',
    ],
  })
  page = await browser.newPage({ permissions: ['camera'] })
  page.setDefaultTimeout(12000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.warn(msg.text().slice(0, 200))
  })
  const click = (sel) => page.locator(sel).click()
  const show = (sel) => page.waitForSelector(sel)
  const ready = () =>
    page.waitForFunction(() => Number(document.querySelector('#score').textContent) > 0)
  const file = async (btn) => {
    const f = page.waitForEvent('filechooser')
    await click(btn)
    await (await f).setFiles(img)
  }
  await page.goto(url)
  await ready()
  for (const [width, height] of [
    [1440, 900],
    [1024, 768],
    [820, 1180],
    [320, 640],
    [390, 844],
    [430, 932],
  ]) {
    await page.setViewportSize({ width, height })
    await page.waitForFunction(
      () => document.querySelector('#ratio').textContent === (innerWidth <= 740 ? '3:4' : '4:3'),
    )
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    const rect = await page.locator('#frame').boundingBox()
    assert.ok(Math.abs(rect.width / rect.height - (width <= 740 ? 0.75 : 4 / 3)) < 0.01)
    if (process.env.SCREENSHOTS)
      await page.screenshot({ path: join(process.env.SCREENSHOTS, width + '.png') })
  }
  console.log('✓ 6 responsive sizes and aspect ratios')
  await click('#grid-btn')
  assert.equal(await page.isVisible('#grid'), false)
  await click('#expand')
  await click('#expand')
  await click('#open-look')
  await click('#presets button:last-child')
  await click('#sheet .close')
  await click('#shutter')
  await show('#result')
  const inspect = () =>
    page.evaluate(async () => {
      const img = document.querySelector('#output')
      await img.decode()
      const c = document.createElement('canvas'),
        ctx = c.getContext('2d')
      ctx.drawImage(img, 0, 0, 1, 1)
      return [img.naturalWidth, img.naturalHeight, ...ctx.getImageData(0, 0, 1, 1).data]
    })
  const [w, h, r, g, b] = await inspect()
  assert.ok(Math.abs(w / h - 0.75) < 0.002 && Math.abs(r - g) < 3 && Math.abs(r - b) < 3 && r > 10)
  await click('#versions button:last-child')
  const orig = await inspect()
  assert.notDeepEqual(orig.slice(2, 5), [r, g, b])
  const download = page.waitForEvent('download')
  await click('#save')
  assert.match((await download).suggestedFilename(), /-original.jpg$/)
  await click('#again')
  console.log('✓ Grid, focus view, filter, capture, pixel data, original and JPEG download')
  await file('#import')
  await page.waitForFunction(() => document.querySelector('#source').textContent === '导入照片')
  await ready()
  await click('#match')
  await file('#pick')
  await page.waitForFunction(() => document.querySelector('#score').textContent === '100')
  assert.ok(
    await page.evaluate(
      () => document.querySelector('#target').getContext('2d').getImageData(15, 15, 1, 1).data[3] > 0,
    ),
  )
  await click('[data-z="2"]')
  assert.ok(Number(await page.innerText('#score')) < 90)
  await click('[data-z="1"]')
  await click('#clear')
  await click('#portrait')
  console.log('✓ Real MediaPipe inference on imports, reference overlay, pose score and zoom')
  await click('#start')
  await show('video')
  await ready()
  await click('#flip')
  await show('video')
  await ready()
  await click('#flip')
  await show('video')
  await ready()
  console.log('Camera analysis', await page.innerText('#score'), await page.innerText('#hint'))
  await click('.tools [data-toggle="auto"]')
  await show('#result')
  assert.equal(await page.getAttribute('.tools [data-toggle="auto"]', 'aria-checked'), 'false')
  await click('#again')
  await click('#start')
  assert.ok(await page.evaluate(() => !document.querySelector('video').srcObject))
  console.log('✓ Camera video stream, switch, automatic capture, shutdown')
  await page.setViewportSize({ width: 1366, height: 768 })
  await click('#tune')
  await show('#sheet #adjust')
  await click('#sheet .close')
  await page.context().clearPermissions()
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException('denied', 'NotAllowedError')
    }
  })
  await click('#start')
  await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('拒绝'))
  assert.equal(await page.isVisible('#photo'), true)
  console.log('✓ Desktop adjustments and permission denial fallback')
  assert.deepEqual(errors, [])
} catch (err) {
  if (page) console.error(await page.locator('body').innerText(), errors)
  throw err
} finally {
  await browser?.close()
  rmSync(temp, { recursive: true, force: true })
}
