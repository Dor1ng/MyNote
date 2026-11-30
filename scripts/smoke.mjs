import { chromium } from '@playwright/test'

const browser = await chromium.connectOverCDP(process.env.CDP_URL || 'http://127.0.0.1:9222')
const context = browser.contexts()[0]
if (!context) throw new Error('No Electron renderer context found')
const page = context.pages()[0]
if (!page) throw new Error('No Electron page found')

await page.waitForLoadState('domcontentloaded')
await page.reload()
await page.waitForLoadState('domcontentloaded')
await page.evaluate(() => window.notesApi.updateSettings({ saveMode: 'auto', autoSaveSeconds: 1 }))
await page.reload()
await page.waitForLoadState('domcontentloaded')
await page.getByText('11月30日 星期一').first().waitFor()

await page.getByRole('button', { name: '新建' }).click()
await page.getByRole('dialog', { name: '新建笔记' }).getByRole('button', { name: /每日复盘/ }).click()
await page.getByLabel('笔记标题').waitFor()
const testTitle = `自动化测试复盘-${Date.now()}`
await page.getByLabel('笔记标题').fill(testTitle)
await page.locator('.tiptap-document').click()
await page.keyboard.press('Control+End')
await page.keyboard.type('自动化测试正文：二叉搜索树复习完成。')
await page.waitForTimeout(1600)

const saveText = await page.locator('.save-indicator').innerText()
if (!saveText.includes('已保存')) throw new Error(`Expected saved state, received: ${saveText}`)

const compactTitles = await page.locator('.compact-note-title').allTextContents()
if (!compactTitles.includes(testTitle)) throw new Error('Created note did not appear in compact list')

const compactText = await page.locator('.merged-note-row').first().innerText()
if (compactText.includes('自动化测试正文')) throw new Error('Compact list must not render note body')

await page.getByRole('button', { name: '打开设置' }).click()
await page.getByRole('button', { name: '存储管理' }).click()
await page.getByRole('heading', { name: '本地笔记存储' }).waitFor()
const storageText = await page.locator('.storage-summary').innerText()
if (!storageText.includes('上限')) throw new Error('Storage summary did not render quota')

console.log(
  JSON.stringify(
    {
      title: await page.title(),
      compactTitles,
      saveText,
      storageText
    },
    null,
    2
  )
)

await browser.close()
