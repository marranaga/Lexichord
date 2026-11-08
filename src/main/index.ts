import { app, BrowserWindow, ipcMain } from 'electron'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import { EVENT_STATUS, EVENT_STROKE } from '../shared/api'
import { LibraryRepo } from './db/repo'
import { openDatabase } from './db/schema'
import { DeviceManager } from './device'
import { createHandlers, registerIpc } from './ipc'
import { listPorts, openSerialPort, SerialStrokeSource } from './serial/serialSource'

function createWindow(): void {
  const mainWindow = new BrowserWindow({
    width: 1000,
    height: 700,
    show: false,
    autoHideMenuBar: true,
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  mainWindow.webContents.on('will-navigate', (event) => event.preventDefault())

  // HMR for renderer base on electron-vite cli.
  // Load the remote URL for development or the local html file for production.
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function broadcast(channel: string, ...args: unknown[]): void {
  BrowserWindow.getAllWindows().forEach((window) => window.webContents.send(channel, ...args))
}

app.whenReady().then(() => {
  electronApp.setAppUserModelId('com.lexichord.app')

  const db = openDatabase(join(app.getPath('userData'), 'lexichord.db'))
  const repo = new LibraryRepo(db)
  const device = new DeviceManager({
    repo,
    createSource: (path) => new SerialStrokeSource({ path, open: openSerialPort }),
    listPorts
  })
  device.onStroke((stroke) => broadcast(EVENT_STROKE, stroke))
  device.onStatus((status, detail) => broadcast(EVENT_STATUS, status, detail))
  registerIpc(ipcMain, createHandlers({ repo, device, now: () => new Date() }))

  // Default open or close DevTools by F12 in development
  // and ignore CommandOrControl + R in production.
  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  createWindow()
  void device.init()

  app.on('activate', function () {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })

  // Release the serial port and flush the database before exiting.
  app.once('will-quit', (event) => {
    event.preventDefault()
    device.dispose().finally(() => {
      db.close()
      app.exit()
    })
  })
})

// Quit when all windows are closed, except on macOS. There, it's common
// for applications and their menu bar to stay active until the user quits
// explicitly with Cmd + Q.
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
