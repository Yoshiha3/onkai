import { app, BrowserWindow, dialog, ipcMain, protocol, session, shell } from 'electron'
import { existsSync } from 'fs'
import { join } from 'path'
import { IPC_EVENTS } from '@platform/ipcContract'
import { registerAllIpcHandlers, type BuiltinResourceSubdir } from './ipc'
import { loadAllVisualizerPacks } from './packRepository'
import {
  applySessionSecurity,
  applyWindowSecurity,
  assertTrustedIpcEvent,
  createGuardedIpcMain
} from './security'
import { ensureWorkspaceDirectories, SettingsRepository } from './settingsRepository'
import { UpdateService } from './updaterService'
import {
  createVisualizerPackDirectoryMap,
  registerVisualizerProtocolHandler,
  registerVisualizerProtocolScheme
} from './visualizerProtocol'

registerVisualizerProtocolScheme(protocol)

function getBuiltinResourcesSubdir(subdir: BuiltinResourceSubdir): string {
  if (app.isPackaged) {
    return join(process.resourcesPath, subdir)
  }
  if (subdir === 'visualizers') {
    return join(app.getAppPath(), 'out', 'visualizers', 'packs')
  }
  return join(app.getAppPath(), 'resources', subdir)
}

function getWindowIconPath(): string | undefined {
  const candidate = app.isPackaged
    ? join(process.resourcesPath, 'icon.png')
    : join(app.getAppPath(), 'build', 'icon.png')
  return existsSync(candidate) ? candidate : undefined
}

function getUpdateDownloadDir(): string {
  try {
    return app.getPath('downloads')
  } catch {
    return join(app.getPath('userData'), 'updates')
  }
}

const rendererHtmlPath = join(__dirname, '../renderer/index.html')
const devServerUrl = process.env.ELECTRON_RENDERER_URL

let mainWindow: BrowserWindow | null = null

function createWindow(): void {
  const windowIcon = process.platform === 'darwin' ? undefined : getWindowIconPath()

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 640,
    title: 'Onkai',
    backgroundColor: '#f6f7f9',
    ...(windowIcon ? { icon: windowIcon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  applyWindowSecurity(mainWindow, { rendererHtmlPath, devServerUrl })

  if (devServerUrl) {
    void mainWindow.loadURL(devServerUrl)
  } else {
    void mainWindow.loadFile(rendererHtmlPath)
  }

  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

void app.whenReady().then(() => {
  applySessionSecurity(session.defaultSession)

  const defaultWorkspace = join(app.getPath('documents'), 'Onkai')
  const settingsRepo = new SettingsRepository(app.getPath('userData'), defaultWorkspace)
  const initialSettings = settingsRepo.load()
  settingsRepo.seedSamplePacksIfNeeded(getBuiltinResourcesSubdir('samples'))

  const visualizerPackDirs = createVisualizerPackDirectoryMap()
  const initialPaths = ensureWorkspaceDirectories(initialSettings.workspaceDir)
  visualizerPackDirs.update(
    loadAllVisualizerPacks(getBuiltinResourcesSubdir('visualizers'), initialPaths.visualizers)
  )

  registerVisualizerProtocolHandler(protocol, {
    hostScriptPath: join(__dirname, '../visualizers/sandbox/host.js'),
    getPackDirectory: (packId) => visualizerPackDirs.get(packId)
  })

  const guardedIpcMain = createGuardedIpcMain(ipcMain, (event) =>
    assertTrustedIpcEvent(event, rendererHtmlPath, devServerUrl)
  )

  const updateService = new UpdateService({
    currentVersion: app.getVersion(),
    env: {
      isPackaged: app.isPackaged,
      platform: process.platform,
      arch: process.arch,
      isPortableWindows: Boolean(process.env.PORTABLE_EXECUTABLE_DIR),
      isAppImage: Boolean(process.env.APPIMAGE),
      isMacAutoUpdateEnabled: false
    },
    shell,
    getDownloadDir: getUpdateDownloadDir
  })

  updateService.subscribe((state) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(IPC_EVENTS.onUpdateStateChanged, state)
    }
  })

  app.on('before-quit', () => {
    updateService.dispose()
  })

  registerAllIpcHandlers({
    ipcMain: guardedIpcMain,
    dialog,
    shell,
    settingsRepo,
    getBuiltinResourcesSubdir,
    onVisualizerPacksLoaded: (packs) => visualizerPackDirs.update(packs),
    updateService
  })
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
