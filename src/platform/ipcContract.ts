import type { PlatformAdapter, PlatformEventAdapter, PlatformInvokeAdapter } from './types'

/**
 * Single source of truth mapping every request/response PlatformAdapter method to its Electron IPC channel.
 * Adding a method to PlatformInvokeAdapter requires declaring its channel here at compile time.
 */
export const IPC_CHANNELS = {
  saveProjectFile: 'project:save',
  writeProjectFile: 'project:write',
  openProjectFile: 'project:open',
  saveExportFile: 'audio:saveExport',
  loadSettings: 'settings:load',
  saveSettings: 'settings:save',
  chooseWorkspaceDir: 'workspace:choose',
  openFolder: 'workspace:openFolder',
  listThemePacks: 'packs:listThemes',
  listSoundPacks: 'packs:listSounds',
  listVisualizerPacks: 'packs:listVisualizers',
  restoreSamplePacks: 'packs:restoreSamples',
  listWorkspaceProjects: 'projects:list',
  readWorkspaceProject: 'projects:read',
  createWorkspaceProject: 'projects:create',
  renameWorkspaceProject: 'projects:rename',
  duplicateWorkspaceProject: 'projects:duplicate',
  deleteWorkspaceProject: 'projects:delete',
  getUpdateState: 'updater:getState',
  checkForUpdates: 'updater:check',
  downloadUpdate: 'updater:download',
  cancelUpdateDownload: 'updater:cancelDownload',
  applyUpdate: 'updater:apply',
  openReleasePage: 'updater:openReleasePage'
} as const satisfies Record<keyof PlatformInvokeAdapter, string>

/**
 * Single source of truth mapping every Main -> Renderer subscription method to its Electron IPC event channel.
 */
export const IPC_EVENTS = {
  onUpdateStateChanged: 'updater:stateChanged'
} as const satisfies Record<keyof PlatformEventAdapter, string>

export type PlatformMethod = keyof PlatformInvokeAdapter
export type PlatformEventMethod = keyof PlatformEventAdapter
export type IpcChannel = (typeof IPC_CHANNELS)[PlatformMethod]
export type IpcEventChannel = (typeof IPC_EVENTS)[PlatformEventMethod]
export type IpcArgs<K extends PlatformMethod> = Parameters<PlatformInvokeAdapter[K]>
export type IpcResult<K extends PlatformMethod> = Awaited<ReturnType<PlatformInvokeAdapter[K]>>

export interface IpcMainLike {
  handle(channel: string, listener: (event: unknown, ...args: unknown[]) => unknown): void
}

export type IpcEventSubscribeFn = (
  channel: string,
  listener: (...args: unknown[]) => void
) => () => void

/**
 * Registers a type-safe Electron ipcMain handler keyed by PlatformInvokeAdapter method name.
 * Both argument types and return type are verified against PlatformInvokeAdapter at compile time.
 */
export function registerTypedIpcHandler<K extends PlatformMethod>(
  ipcMain: IpcMainLike,
  method: K,
  handler: (...args: IpcArgs<K>) => IpcResult<K> | Promise<IpcResult<K>>
): void {
  ipcMain.handle(IPC_CHANNELS[method], (_event, ...args) => handler(...(args as IpcArgs<K>)))
}

/**
 * Builds the preload window.onkai bridge directly from IPC_CHANNELS and IPC_EVENTS so adding a new
 * PlatformAdapter method requires zero manual boilerplate in preload.
 */
export function createIpcPlatformBridge(
  invoke: (channel: string, ...args: unknown[]) => Promise<unknown>,
  subscribe?: IpcEventSubscribeFn
): PlatformAdapter {
  const bridge: Record<string, (...args: unknown[]) => unknown> = {}
  for (const [method, channel] of Object.entries(IPC_CHANNELS)) {
    bridge[method] = (...args: unknown[]) => invoke(channel, ...args)
  }
  for (const [method, channel] of Object.entries(IPC_EVENTS)) {
    bridge[method] = (listener: unknown) => {
      if (!subscribe || typeof listener !== 'function') {
        return () => {}
      }
      return subscribe(channel, listener as (...args: unknown[]) => void)
    }
  }
  return bridge as unknown as PlatformAdapter
}
