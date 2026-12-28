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

await page.reload()
await page.waitForLoadState('domcontentloaded')
await page.evaluate(() => window.notesApi.updateSettings({ saveMode: 'auto', autoSaveSeconds: 1 }))
await page.reload()
await page.waitForLoadState('domcontentloaded')
await page.setViewportSize({ width: 1024, height: 720 })
await page.waitForTimeout(250)

const layout = await page.evaluate(() => {
  const workspace = document.querySelector('.workspace')
  const sidebar = document.querySelector('.combined-sidebar')
  const editor = document.querySelector('.editor-pane')
  const row = document.querySelector('.merged-note-row')
  const toolbar = document.querySelector('.editor-toolbar')
  return {
    bodyOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    workspaceOverflow: workspace ? workspace.scrollWidth > workspace.clientWidth : null,
    sidebarWidth: sidebar?.getBoundingClientRect().width ?? 0,
    editorWidth: editor?.getBoundingClientRect().width ?? 0,
    rowHeight: row?.getBoundingClientRect().height ?? null,
    toolbarOverflow: toolbar ? toolbar.scrollWidth > toolbar.clientWidth : null,
    oldListPanePresent: Boolean(document.querySelector('.note-list-pane'))
  }
})

if (layout.bodyOverflow || layout.workspaceOverflow) throw new Error(`Unexpected overflow: ${JSON.stringify(layout)}`)
if (layout.oldListPanePresent) throw new Error('Legacy middle list pane is still rendered')
if (layout.editorWidth < 400) throw new Error(`Editor is too narrow: ${layout.editorWidth}`)
if (layout.rowHeight !== null && layout.rowHeight > 52) {
  throw new Error(`Merged note row is too tall: ${layout.rowHeight}`)
}

if ((await page.locator('.calendar-popover').count()) !== 0) throw new Error('Calendar should be collapsed initially')
await page.getByRole('button', { name: /^今天/ }).click()
await page.locator('.calendar-popover').waitFor()
await page.locator('.calendar-day:not(.outside)').filter({ hasText: /^1$/ }).first().click()
await page.locator('.empty-editor-card').waitFor()
const emptyStateOffset = await page.evaluate(() => {
  const pane = document.querySelector('.editor-pane')?.getBoundingClientRect()
  const card = document.querySelector('.empty-editor-card')?.getBoundingClientRect()
  if (!pane || !card) return 999
  return Math.abs((pane.top + pane.height / 2) - (card.top + card.height / 2))
})
if (emptyStateOffset > 40) throw new Error(`Empty editor guide is not vertically centered: ${emptyStateOffset}`)
await page.getByRole('button', { name: /^今天/ }).click()
await page.locator('.calendar-popover').waitFor()
await page.getByRole('button', { name: /^今天/ }).click()
await page.locator('.calendar-popover').waitFor({ state: 'detached' })

await page.getByRole('button', { name: '新建', exact: true }).click()
const newNoteDialog = page.getByRole('dialog', { name: '新建笔记' })
await newNoteDialog.waitFor()
if ((await newNoteDialog.locator('.new-note-option').count()) !== 6) {
  throw new Error('New-note dialog did not show all note types')
}
await newNoteDialog.getByLabel('关闭', { exact: true }).click()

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
  window.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, pointerId: 1, bubbles: true }))
  window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, bubbles: true }))
}, { x: box.x + 64, y: box.y + 100 })
await page.waitForTimeout(300)
const resizedSidebar = await page.locator('.combined-sidebar').evaluate((element) => element.getBoundingClientRect().width)
if (resizedSidebar < layout.sidebarWidth + 30) throw new Error(`Sidebar drag did not resize: ${resizedSidebar}`)
await handle.dblclick()
await page.waitForTimeout(200)

const noteRowCount = await page.locator('.merged-note-row').count()
const rowDeleteCount = await page.locator('.note-row-delete').count()
if (noteRowCount > 0 && rowDeleteCount !== noteRowCount) throw new Error('Every note row must have a delete button')
if ((await page.getByRole('button', { name: '插入链接' }).count()) !== 0) throw new Error('Link control should be removed')
if ((await page.getByRole('button', { name: '引用' }).count()) !== 0) throw new Error('Quote control should be removed')

const editorText = page.locator('.tiptap-document')
await editorText.click()
const defaultFont = await editorText.evaluate((element) => getComputedStyle(element).fontFamily)
const editorOutline = await editorText.evaluate((element) => getComputedStyle(element).outlineStyle)
if (!defaultFont.includes('DengXian') && !defaultFont.includes('等线')) {
  throw new Error(`Unexpected default editor font: ${defaultFont}`)
}
if (editorOutline !== 'none') throw new Error(`Editor focus outline should be removed: ${editorOutline}`)

await page.getByLabel('行间距').selectOption('1.25')
const lineHeight = await page.locator('.tiptap-document p').first().evaluate((element) => getComputedStyle(element).lineHeight)
if (lineHeight === 'normal') throw new Error('Line-height control did not update paragraph spacing')
await page.getByLabel('行间距').selectOption('1.5')

await page.getByLabel('编辑页左右边距').fill('88')
await page.getByLabel('编辑页左右边距').blur()
await page.waitForTimeout(200)
const pagePadding = await page.locator('.editor-page').evaluate((element) => getComputedStyle(element).paddingLeft)
if (Math.abs(Number.parseFloat(pagePadding) - 88) > 1) throw new Error(`Page margin did not update: ${pagePadding}`)

await page.getByRole('button', { name: '表格工具' }).click()
await page.locator('.table-size-fields input').nth(0).fill('2')
await page.locator('.table-size-fields input').nth(1).fill('4')
await page.locator('.table-tools-menu').getByRole('button', { name: '插入', exact: true }).click()
await page.waitForTimeout(100)
let tableRowCount = await page.locator('.tiptap-document table tr').count()
let tableColumnCount = await page.locator('.tiptap-document table tr').first().locator('th,td').count()
if (tableRowCount !== 2 || tableColumnCount !== 4) {
  throw new Error(`Custom table size failed: ${tableRowCount}x${tableColumnCount}`)
}
await page.getByRole('button', { name: '表格工具' }).click()
await page.locator('.table-tools-menu').getByRole('button', { name: '下方加行' }).click()
await page.locator('.table-tools-menu').getByRole('button', { name: '右侧加列' }).click()
await page.waitForTimeout(100)
tableRowCount = await page.locator('.tiptap-document table tr').count()
tableColumnCount = await page.locator('.tiptap-document table tr').first().locator('th,td').count()
if (tableRowCount !== 3 || tableColumnCount !== 5) {
  throw new Error(`Table resizing failed: ${tableRowCount}x${tableColumnCount}`)
}
await page.locator('.table-tools-menu').getByRole('button', { name: '删除整个表格' }).click()
if ((await page.locator('.tiptap-document table').count()) !== 0) throw new Error('Table deletion failed')

await page.locator('.tiptap-document').click()
await page.keyboard.press('Control+End')
await page.keyboard.press('Enter')
await page.keyboard.insertText('（）')
await page.keyboard.press('ArrowLeft')
await page.keyboard.insertText('中')
await page.keyboard.insertText('X')
const bracketParagraph = await page.locator('.tiptap-document p').last().innerText()
if (!bracketParagraph.includes('（中X）')) {
  throw new Error(`Cursor moved outside brackets: ${bracketParagraph}`)
}
const paragraphGap = await page.locator('.tiptap-document p').evaluateAll((paragraphs) => {
  const previous = paragraphs.at(-2)?.getBoundingClientRect()
  const current = paragraphs.at(-1)?.getBoundingClientRect()
  return previous && current ? current.top - previous.bottom : 999
})
if (paragraphGap > 1) throw new Error(`Enter-created paragraph spacing differs from line spacing: ${paragraphGap}`)

await page.locator('.tiptap-document p').last().click({ clickCount: 3 })
await page.getByRole('button', { name: '高亮' }).click()
await page.locator('.tiptap-document mark').last().waitFor()
await page.getByLabel('荧光笔颜色').evaluate((element) => {
  const input = element
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  setter?.call(input, '#ff0000')
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
})
await page.waitForTimeout(100)
const highlightStyle = await page.locator('.tiptap-document mark').last().evaluate((element) => {
  const style = getComputedStyle(element)
  return { padding: style.padding, background: style.backgroundColor }
})
if (highlightStyle.padding !== '0px') throw new Error(`Highlighter creates horizontal spacing: ${highlightStyle.padding}`)
if (highlightStyle.background !== 'rgb(255, 0, 0)') throw new Error(`Highlighter color did not change: ${highlightStyle.background}`)

await page.getByRole('button', { name: '下划线' }).click()
const underlineStyle = await page.locator('.tiptap-document u').last().evaluate((element) => {
  const style = getComputedStyle(element)
  return { offset: style.textUnderlineOffset, thickness: style.textDecorationThickness }
})
if (underlineStyle.offset !== '3px') throw new Error(`Underline offset is incorrect: ${underlineStyle.offset}`)

const tinyPng = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nXQAAAAASUVORK5CYII=',
  'base64'
)
await page.locator('input[type="file"]').setInputFiles({
  name: 'tiny-check.png',
  mimeType: 'image/png',
  buffer: tinyPng
})
const resizableImage = page.locator('.resizable-image').last()
await resizableImage.waitFor()
await resizableImage.locator('img').click({ force: true })
const imageHandle = resizableImage.locator('.image-resize-handle')
const imageBox = await imageHandle.boundingBox()
if (!imageBox) throw new Error('Image resize handle has no bounding box')
await imageHandle.dispatchEvent('pointerdown', {
  clientX: imageBox.x + 2,
  clientY: imageBox.y + 2,
  pointerId: 3,
  button: 0,
  bubbles: true,
  cancelable: true
})
await page.evaluate(({ x, y }) => {
  window.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, pointerId: 3, bubbles: true }))
  window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 3, bubbles: true }))
}, { x: imageBox.x + 180, y: imageBox.y + 2 })
await page.waitForTimeout(250)
const resizedImageWidth = await resizableImage.locator('img').evaluate((element) => getComputedStyle(element).width)
if (Number.parseFloat(resizedImageWidth) < 100) throw new Error(`Image resize failed: ${resizedImageWidth}`)
const moveHandle = resizableImage.locator('.image-move-handle')
const moveBox = await moveHandle.boundingBox()
if (!moveBox) throw new Error('Image move handle has no bounding box')
await moveHandle.dispatchEvent('pointerdown', {
  clientX: moveBox.x + 4,
  clientY: moveBox.y + 4,
  pointerId: 4,
  button: 0,
  bubbles: true,
  cancelable: true
})
await page.evaluate(({ x, y }) => {
  window.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, pointerId: 4, bubbles: true }))
  window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 4, bubbles: true }))
}, { x: moveBox.x + 64, y: moveBox.y + 4 })
await page.waitForTimeout(200)
const imageTransform = await resizableImage.evaluate((element) => element.style.transform)
if (imageTransform === 'translateX(0px)' || imageTransform === '') {
  throw new Error(`Image drag position did not change: ${imageTransform}`)
}
await page.waitForTimeout(1400)
await page.reload()
await page.waitForLoadState('domcontentloaded')
const persistedPagePadding = await page.locator('.editor-page').evaluate((element) => getComputedStyle(element).paddingLeft)
if (Math.abs(Number.parseFloat(persistedPagePadding) - 88) > 1) {
  throw new Error(`Page margin did not persist: ${persistedPagePadding}`)
}
const persistedImage = page.locator('.resizable-image').last()
await persistedImage.waitFor()
const persistedImageWidth = await persistedImage.locator('img').evaluate((element) => getComputedStyle(element).width)
if (Number.parseFloat(persistedImageWidth) < 100) throw new Error(`Image width did not persist: ${persistedImageWidth}`)
const persistedImageTransform = await persistedImage.evaluate((element) => element.style.transform)
if (persistedImageTransform === 'translateX(0px)' || persistedImageTransform === '') {
  throw new Error(`Image position did not persist: ${persistedImageTransform}`)
}

const batchToken = Date.now()
const batchOne = `第一条批量删除小记-${batchToken}`
const batchTwo = `第二条批量删除小记-${batchToken + 1}`
await page.getByRole('button', { name: '快捷小记' }).click()
await page.getByLabel('小记内容').fill(batchOne)
await page.getByRole('button', { name: '保存小记' }).click()
await page.getByText(batchOne, { exact: true }).first().waitFor()
await page.getByRole('button', { name: '快捷小记' }).click()
await page.getByLabel('小记内容').fill(batchTwo)
await page.getByRole('button', { name: '保存小记' }).click()
await page.getByText(batchTwo, { exact: true }).first().waitFor()
await page.locator('.quick-note-editor-label').waitFor()
if ((await page.getByLabel('笔记标题').count()) !== 0) throw new Error('Quick notes must not show a title field')

await page.getByRole('button', { name: '快捷小记' }).click()
await page.getByLabel('小记内容').fill('长度限制测试')
await page.getByRole('button', { name: '保存小记' }).click()
await page.getByText('长度限制测试', { exact: true }).first().waitFor()
await page.locator('.tiptap-document').click()
await page.keyboard.press('Control+A')
await page.keyboard.press('Backspace')
await page.locator('.tiptap-document').pressSequentially('字'.repeat(55))
await page.waitForTimeout(200)
const quickLength = Array.from(await page.locator('.tiptap-document').innerText()).length
if (quickLength > 50 || quickLength < 45) throw new Error(`Quick note limit failed: ${quickLength}`)

await page.getByRole('button', { name: '批量', exact: true }).click()
await page.locator('.merged-note-row').filter({ hasText: batchOne }).locator('.note-select-checkbox').check()
await page.locator('.merged-note-row').filter({ hasText: batchTwo }).locator('.note-select-checkbox').check()
await page.waitForTimeout(100)
const checkedCount = await page.locator('.note-select-checkbox:checked').count()
if (checkedCount !== 2) throw new Error(`Batch selection expected 2 notes, received ${checkedCount}`)
await page.getByRole('button', { name: /删除所选/ }).click()
await page.locator('.modal-footer .button.danger').click()
await page.waitForTimeout(300)

await page.getByRole('button', { name: /回收站/ }).click()
await page.getByText(batchOne, { exact: true }).first().click()
await page.locator('.editor-header-actions').getByRole('button', { name: '永久删除' }).click()
await page.locator('.modal-footer .button.danger').click()
await page.waitForTimeout(300)
if (await page.getByText('no handler registered', { exact: false }).count()) {
  throw new Error('Permanent delete IPC handler is still missing')
}
await page.getByRole('button', { name: /全部笔记/ }).click()
await page.locator('.merged-note-row').filter({ hasText: '每日复盘' }).first().click()
await page.getByLabel('笔记标题').waitFor()

await page.getByRole('button', { name: '打开设置' }).click()
const settingsDialog = page.getByRole('dialog', { name: '设置' })
await settingsDialog.waitFor()
await settingsDialog.getByLabel('保存策略').selectOption('manual')
await settingsDialog.locator('.modal-footer').getByRole('button', { name: '保存设置' }).click()
await page.getByText('设置已保存').first().waitFor()
await page.waitForTimeout(200)
await settingsDialog.locator('.modal-footer').getByRole('button', { name: '关闭', exact: true }).click()
await settingsDialog.waitFor({ state: 'detached' })
const titleInput = page.getByLabel('笔记标题')
const titleBeforeManualTest = await titleInput.inputValue()
await titleInput.fill(`${titleBeforeManualTest}M`)
await page.waitForTimeout(1600)
const manualDirtyState = await page.locator('.save-indicator').innerText()
if (!manualDirtyState.includes('未保存')) throw new Error(`Manual mode saved unexpectedly: ${manualDirtyState}`)
await page.keyboard.press('Control+S')
await page.waitForTimeout(250)
const manualSavedState = await page.locator('.save-indicator').innerText()
if (!manualSavedState.includes('已保存')) throw new Error(`Ctrl+S did not save: ${manualSavedState}`)
await page.evaluate(() => window.notesApi.updateSettings({ saveMode: 'auto', autoSaveSeconds: 5 }))

await page.getByRole('button', { name: '打开设置' }).click()
const changelogDialog = page.getByRole('dialog', { name: '设置' })
await changelogDialog.getByRole('button', { name: '更新日志' }).click()
const versions = await changelogDialog.locator('.changelog-entry strong').allTextContents()
if (versions.join(',') !== 'v1.1.01,v1.1.0,v1.0.2,v1.0.1,v1.0.0') {
  throw new Error(`Unexpected changelog versions: ${versions.join(', ')}`)
}
await changelogDialog.getByText('我的笔记 1.1.01').waitFor()
await changelogDialog.getByLabel('关闭', { exact: true }).click()

await page.emulateMedia({ colorScheme: 'dark' })
const darkBackground = await page.locator('.topbar').evaluate((element) => getComputedStyle(element).backgroundColor)
await page.emulateMedia({ colorScheme: 'light' })
const lightBackground = await page.locator('.topbar').evaluate((element) => getComputedStyle(element).backgroundColor)
if (darkBackground === lightBackground) throw new Error('Theme-aware colors did not change')

console.log(
  JSON.stringify(
    { layout, resizedSidebar, defaultFont, editorOutline, emptyStateOffset, lineHeight, paragraphGap, pagePadding, persistedPagePadding, tableRowCount, tableColumnCount, bracketParagraph, highlightStyle, underlineStyle, resizedImageWidth, persistedImageWidth, imageTransform, persistedImageTransform, quickLength, manualDirtyState, manualSavedState, darkBackground, lightBackground, consoleErrors },
    null,
    2
  )
)
if (consoleErrors.length > 0) throw new Error(`Console errors: ${consoleErrors.join('\n')}`)
await browser.close()
