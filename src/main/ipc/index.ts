import { tmpdir } from 'os'
import type { dialog, shell } from 'electron'
import { createDefaultCodecRegistry, type CodecRegistry } from '@codecs/CodecRegistry'
import type { AppSettings, ThemePack, VisualizerPack } from '@core/types'
import type { IpcMainLike } from '@platform/ipcContract'
import { ApprovedPathStore } from '../pathSecurity'
import type { SettingsRepository } from '../settingsRepository'
import { UpdateService } from '../updaterService'
import { registerAudioIpc } from './audioIpc'
import { registerPacksIpc } from './packsIpc'
import { registerProjectIpc } from './projectIpc'
import { registerSettingsIpc } from './settingsIpc'
import { registerUpdaterIpc } from './updaterIpc'

export type BuiltinResourceSubdir = 'themes' | 'sounds' | 'visualizers' | 'samples'

export interface IpcHandlerDeps {
  ipcMain: IpcMainLike
  dialog: Pick<typeof dialog, 'showOpenDialog' | 'showSaveDialog'>
  shell: Pick<typeof shell, 'openPath' | 'trashItem'> &
    Partial<Pick<typeof shell, 'showItemInFolder' | 'openExternal'>>
  settingsRepo: SettingsRepository
  getBuiltinResourcesSubdir: (subdir: BuiltinResourceSubdir) => string
  onVisualizerPacksLoaded?: (packs: readonly VisualizerPack[]) => void
  onThemeAppearanceChanged?: (
    settings: AppSettings,
    loadedThemePacks?: readonly ThemePack[]
  ) => void
  approvedPaths?: ApprovedPathStore
  codecs?: CodecRegistry
  updateService?: UpdateService
}

export interface ResolvedIpcHandlerDeps extends IpcHandlerDeps {
  approvedPaths: ApprovedPathStore
  codecs: CodecRegistry
  updateService: UpdateService
}

function createDefaultUpdateService(shell: IpcHandlerDeps['shell']): UpdateService {
  return new UpdateService({
    currentVersion: '0.0.0',
    env: {
      isPackaged: false,
      platform: process.platform,
      arch: process.arch
    },
    shell: {
      openPath: (targetPath) => shell.openPath(targetPath),
      showItemInFolder: (fullPath) => shell.showItemInFolder?.(fullPath),
      openExternal: async (url) => {
        await shell.openExternal?.(url)
      }
    },
    getDownloadDir: () => tmpdir()
  })
}

export function registerAllIpcHandlers(deps: IpcHandlerDeps): void {
  const resolvedDeps: ResolvedIpcHandlerDeps = {
    ...deps,
    approvedPaths: deps.approvedPaths ?? new ApprovedPathStore(),
    codecs: deps.codecs ?? createDefaultCodecRegistry(),
    updateService: deps.updateService ?? createDefaultUpdateService(deps.shell)
  }
  registerSettingsIpc(resolvedDeps)
  registerPacksIpc(resolvedDeps)
  registerProjectIpc(resolvedDeps)
  registerAudioIpc(resolvedDeps)
  registerUpdaterIpc(resolvedDeps)
}
