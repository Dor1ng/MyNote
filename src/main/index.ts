import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { app, BrowserWindow, dialog, Menu, net, Notification, protocol, shell } from 'electron'
import { NotesDatabase, openNotesDatabase } from './database'
import { registerIpc } from './ipc'
import { WorkspaceService } from './workspace'
import { createReminderPoller } from './taskReminders'
import { taskReminderTime } from '../shared/tasks'

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'my-notes-asset',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true
    }
  }
])

let mainWindow: BrowserWindow | null = null
let db: NotesDatabase | null = null

function dataRoot(): string {
  return process.env.MY_NOTES_DATA_DIR || join(app.getPath('documents'), '我的笔记')
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 720,
    title: '我的笔记',
    show: false,
    backgroundColor: '#f3f3f3',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  mainWindow.once('ready-to-show', () => mainWindow?.show())
  mainWindow.webContents.on('will-prevent-unload', event => {
    if (!mainWindow) return
    const choice = dialog.showMessageBoxSync(mainWindow, {
      type: 'warning',
      buttons: ['返回编辑', '放弃更改并离开'],
      defaultId: 0,
      cancelId: 0,
      message: '仍有未保存的笔记',
      detail: '离开后会丢失未保存的更改。请返回编辑并保存笔记，或确认放弃更改。'
    })
    if (choice === 1) event.preventDefault()
  })
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const current = mainWindow?.webContents.getURL() ?? ''
    if (url !== current && /^https?:\/\//i.test(url)) {
      event.preventDefault()
      void shell.openExternal(url)
    }
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

async function registerAssetProtocol(database: NotesDatabase): Promise<void> {
  protocol.handle('my-notes-asset', (request) => {
    try {
      const requestUrl = new URL(request.url)
      if (requestUrl.hostname !== 'attachments') {
        return new Response('Not found', { status: 404 })
      }
      const relativePath = decodeURIComponent(requestUrl.pathname).replace(/^\/+/, '')
      const filePath = database.media.imagePath(relativePath)
      return net.fetch(pathToFileURL(filePath).toString())
    } catch {
      return new Response('Not found', { status: 404 })
    }
  })
}

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null)
  const root = dataRoot()
  try {
    mkdirSync(root, { recursive: true })
    db = openNotesDatabase(root)
  } catch (error) {
    dialog.showErrorBox('我的笔记启动失败', error instanceof Error ? error.message : String(error))
    app.quit()
    return
  }
  if (process.platform === 'win32') app.setAppUserModelId('local.my-notes')
  await registerAssetProtocol(db)
  const workspace = new WorkspaceService(db)
  registerIpc(db, workspace)
  createWindow()
  if (Notification.isSupported()) {
    const poller = createReminderPoller(db.tasks, task => {
      const alert = new Notification({
        title: '待办提醒 · ' + db?.getProject(task.projectId)?.name,
        body: task.title + '\n' + task.date + ' ' + taskReminderTime(task)
      })
      alert.on('click', () => { mainWindow?.show(); mainWindow?.focus() })
      return alert
    })
    const checkTasks = () => {
      try {
        poller.check(new Date())
      } catch (error) {
        console.warn('检查待办提醒失败', error)
      }
    }
    checkTasks()
    const timer = setInterval(checkTasks, 30_000)
    app.on('will-quit', () => {
      clearInterval(timer)
      poller.stop()
    })
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('will-quit', () => {
  db?.close()
  db = null
})
