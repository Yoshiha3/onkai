import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  nativeTheme,
  protocol,
  session,
  shell
} from 'electron'
import { existsSync } from 'fs'
import { join } from 'path'
import type { AppSettings, ThemePack } from '@core/types'
import { mergeThemePacks } from '@packs/packMerger'
import {
  DEFAULT_WINDOW_BG_COLOR,
  resolveWindowAppearance,
  type WindowThemeAppearance
} from '@packs/themeApplier'
import { IPC_EVENTS } from '@platform/ipcContract'
import { registerAllIpcHandlers, type BuiltinResourceSubdir } from './ipc'
import { loadAllThemePacks, loadAllVisualizerPacks } from './packRepository'
import {
  applySessionSecurity,
  applyWindowSecurity,
  assertTrustedIpcEvent,
  createGuardedIpcMain
} from './security'
import { ensureWorkspaceDirectories, SettingsRepository } from './settingsRepository'
import {
  createThemePackDirectoryMap,
  registerThemeProtocolHandler,
  registerThemeProtocolScheme
} from './themeProtocol'
import { UpdateService } from './updaterService'
import {
  createVisualizerPackDirectoryMap,
  registerVisualizerProtocolHandler,
  registerVisualizerProtocolScheme
} from './visualizerProtocol'

registerVisualizerProtocolScheme(protocol)
registerThemeProtocolScheme(protocol)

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
let currentWindowAppearance: WindowThemeAppearance = {
  backgroundColor: DEFAULT_WINDOW_BG_COLOR,
  colorScheme: 'light'
}
const themePackDirs = createThemePackDirectoryMap()

function syncWindowAppearance(
  settings: AppSettings,
  loadedThemePacks?: readonly ThemePack[]
): void {
  const paths = ensureWorkspaceDirectories(settings.workspaceDir)
  const themePacks =
    loadedThemePacks ?? loadAllThemePacks(getBuiltinResourcesSubdir('themes'), paths.themes)
  themePackDirs.update(themePacks)
  const merged = mergeThemePacks(themePacks, settings.activeThemePackIds)
  currentWindowAppearance = resolveWindowAppearance(merged.tokens)
  nativeTheme.themeSource = currentWindowAppearance.colorScheme
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setBackgroundColor(currentWindowAppearance.backgroundColor)
  }
}

function createWindow(): void {
  const windowIcon = process.platform === 'darwin' ? undefined : getWindowIconPath()

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 640,
    title: 'Onkai',
    autoHideMenuBar: true,
    backgroundColor: currentWindowAppearance.backgroundColor,
    show: false,
    ...(windowIcon ? { icon: windowIcon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  })

  applyWindowSecurity(mainWindow, { rendererHtmlPath, devServerUrl })

  let shown = false
  const showWindow = (): void => {
    if (shown || !mainWindow || mainWindow.isDestroyed()) return
    shown = true
    mainWindow.show()
  }
  const fallbackShowTimer = setTimeout(showWindow, 1500)
  mainWindow.once('ready-to-show', () => {
    clearTimeout(fallbackShowTimer)
    showWindow()
  })

  if (devServerUrl) {
    void mainWindow.loadURL(devServerUrl)
  } else {
    void mainWindow.loadFile(rendererHtmlPath)
  }

  mainWindow.on('closed', () => {
    clearTimeout(fallbackShowTimer)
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
  syncWindowAppearance(initialSettings)
  visualizerPackDirs.update(
    loadAllVisualizerPacks(getBuiltinResourcesSubdir('visualizers'), initialPaths.visualizers)
  )

  registerVisualizerProtocolHandler(protocol, {
    hostScriptPath: join(__dirname, '../visualizers/sandbox/host.js'),
    getPackDirectory: (packId) => visualizerPackDirs.get(packId)
  })
  registerThemeProtocolHandler(protocol, {
    getPackDirectory: (packId) => themePackDirs.get(packId)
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
    onThemeAppearanceChanged: (settings, packs) => syncWindowAppearance(settings, packs),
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
