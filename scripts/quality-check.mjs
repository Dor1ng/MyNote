import { chromium } from '@playwright/test'

const browser = await chromium.connectOverCDP(process.env.CDP_URL || 'http://127.0.0.1:9222')
const context = browser.contexts()[0]
const page = context?.pages()[0]
if (!page) throw new Error('No Electron page found')

const consoleErrors = []
page.on('console', (message) => {
  if (message.type() === 'error') consoleErrors.push(message.text())
})
page.on('pageerror', (error) => consoleErrors.push(error.message))

await page.waitForLoadState('domcontentloaded')
await page.reload()
await page.waitForLoadState('domcontentloaded')
await page.setViewportSize({ width: 1024, height: 720 })
await page.waitForTimeout(200)

const layout = await page.evaluate(() => {
  const workspace = document.querySelector('.workspace')
  const sidebar = document.querySelector('.sidebar')
  const list = document.querySelector('.note-list-pane')
  const editor = document.querySelector('.editor-pane')
  const compact = document.querySelector('.compact-note')
  const toolbar = document.querySelector('.editor-toolbar')
  return {
    bodyOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    workspaceOverflow: workspace ? workspace.scrollWidth > workspace.clientWidth : null,
    sidebarWidth: sidebar?.getBoundingClientRect().width ?? 0,
    listWidth: list?.getBoundingClientRect().width ?? 0,
    editorWidth: editor?.getBoundingClientRect().width ?? 0,
    compactHeight: compact?.getBoundingClientRect().height ?? null,
    toolbarOverflow: toolbar ? toolbar.scrollWidth > toolbar.clientWidth : null
  }
})

if (layout.bodyOverflow || layout.workspaceOverflow) throw new Error(`Unexpected overflow: ${JSON.stringify(layout)}`)
if (layout.editorWidth < 400) throw new Error(`Editor is too narrow: ${layout.editorWidth}`)
if (layout.compactHeight !== null && layout.compactHeight > 60) {
  throw new Error(`Compact note is too tall: ${layout.compactHeight}`)
}

const handle = page.locator('.resize-handle').first()
const box = await handle.boundingBox()
if (!box) throw new Error('Resize handle has no bounding box')
await handle.dispatchEvent('pointerdown', {
  clientX: box.x + 2,
  clientY: box.y + 100,
  pointerId: 1,
  button: 0,
  bubbles: true,
  cancelable: true
})
await page.evaluate(({ x, y }) => {
  window.dispatchEvent(
    new PointerEvent('pointermove', {
      clientX: x,
      clientY: y,
      pointerId: 1,
      bubbles: true
    })
  )
}, { x: box.x + 64, y: box.y + 100 })
await page.evaluate(() => {
  window.dispatchEvent(
    new PointerEvent('pointerup', {
      pointerId: 1,
      bubbles: true
    })
  )
})
await page.waitForTimeout(250)
const resizedSidebar = await page.locator('.sidebar').evaluate((element) => element.getBoundingClientRect().width)
if (Math.abs(resizedSidebar - layout.sidebarWidth) < 5) {
  throw new Error(`Sidebar drag did not resize: ${resizedSidebar}`)
}
await page.waitForTimeout(350)
await page.reload()
await page.waitForLoadState('domcontentloaded')
const persistedSidebar = await page.locator('.sidebar').evaluate((element) => element.getBoundingClientRect().width)
if (Math.abs(persistedSidebar - resizedSidebar) > 3) {
  throw new Error(`Sidebar width did not persist: ${persistedSidebar}`)
}
const handleAfterReload = page.locator('.resize-handle').first()
await handleAfterReload.dblclick()
await page.waitForTimeout(200)

const listHandle = page.locator('.resize-handle').nth(1)
const listHandleBox = await listHandle.boundingBox()
if (!listHandleBox) throw new Error('List resize handle has no bounding box')
await listHandle.dispatchEvent('pointerdown', {
  clientX: listHandleBox.x + 2,
  clientY: listHandleBox.y + 100,
  pointerId: 2,
  button: 0,
  bubbles: true,
  cancelable: true
})
await page.evaluate(({ x, y }) => {
  window.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, pointerId: 2, bubbles: true }))
  window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 2, bubbles: true }))
}, { x: listHandleBox.x + 52, y: listHandleBox.y + 100 })
await page.waitForTimeout(250)
const resizedList = await page.locator('.note-list-pane').evaluate((element) => element.getBoundingClientRect().width)
if (resizedList <= layout.listWidth) throw new Error(`List drag did not resize: ${resizedList}`)
await listHandle.dblclick()
await page.waitForTimeout(150)

await page.getByRole('button', { name: /当前项目/ }).click()
await page.getByRole('menuitem', { name: /管理项目和归档/ }).click()
await page.getByRole('dialog', { name: '项目管理' }).waitFor()
await page.getByRole('button', { name: '新建项目' }).click()
await page.locator('.project-dialog-detail .text-input').first().fill('界面质量检查项目')
await page.getByRole('button', { name: '创建项目' }).click()
await page.getByRole('dialog', { name: '项目管理' }).waitFor({ state: 'detached' })
await page.getByText('界面质量检查项目').first().waitFor()

await page.getByRole('button', { name: /当前项目/ }).click()
await page.getByRole('menuitem', { name: /管理项目和归档/ }).click()
const weeklyToggle = page.locator('.switch-row input[type="checkbox"]')
await weeklyToggle.check()
await page.getByRole('button', { name: '保存设置' }).click()
await page.getByRole('dialog', { name: '项目管理' }).locator('.modal-footer').getByRole('button', { name: '关闭', exact: true }).click()
await page.getByRole('button', { name: /本周复盘/ }).click()
await page.getByLabel('笔记标题').waitFor()
const weeklyTitle = await page.getByLabel('笔记标题').inputValue()
if (!weeklyTitle.includes('本周复盘')) throw new Error(`Weekly review was not generated: ${weeklyTitle}`)
const weeklyCompactHeight = await page.locator('.compact-note').first().evaluate((element) => element.getBoundingClientRect().height)
if (weeklyCompactHeight > 60) throw new Error(`Weekly compact note is too tall: ${weeklyCompactHeight}`)

const tinyPng = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nXQAAAAASUVORK5CYII=',
  'base64'
)
await page.locator('input[type="file"]').setInputFiles({
  name: 'tiny-check.png',
  mimeType: 'image/png',
  buffer: tinyPng
})
const attachmentImage = page.locator('.tiptap-document img[src^="my-notes-asset://"]')
await attachmentImage.waitFor()
const imageLoaded = await attachmentImage.evaluate((image) => image.complete && image.naturalWidth > 0)
if (!imageLoaded) throw new Error('Attachment image did not load through the custom protocol')

await page.getByLabel('搜索当前项目').fill('本周')
await page.getByText(/搜索“本周”/).waitFor()
if ((await page.locator('.compact-note').count()) === 0) throw new Error('Search returned no weekly review')
await page.getByRole('button', { name: '清空搜索' }).click()

await page.getByRole('button', { name: /当前项目/ }).click()
await page.getByRole('menuitem', { name: /^默认项目/ }).click()
await page.getByText('默认项目').first().waitFor()
await page.getByRole('button', { name: /^今天/ }).click()
await page.waitForTimeout(250)
if ((await page.locator('.compact-note').count()) === 0) {
  throw new Error('Project switch did not restore the default project notes')
}

await page.emulateMedia({ colorScheme: 'dark' })
const darkBackground = await page.locator('.topbar').evaluate((element) => getComputedStyle(element).backgroundColor)
await page.emulateMedia({ colorScheme: 'light' })
const lightBackground = await page.locator('.topbar').evaluate((element) => getComputedStyle(element).backgroundColor)
if (darkBackground === lightBackground) throw new Error('Theme-aware colors did not change')

await page.screenshot({ path: 'test-results/app-quality-check.png', fullPage: true })
console.log(JSON.stringify({ layout, resizedSidebar, weeklyTitle, darkBackground, lightBackground, consoleErrors }, null, 2))

if (consoleErrors.length > 0) throw new Error(`Console errors: ${consoleErrors.join('\n')}`)
await browser.close()
