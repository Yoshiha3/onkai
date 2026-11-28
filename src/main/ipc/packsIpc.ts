import { join } from 'path'
import { registerTypedIpcHandler } from '@platform/ipcContract'
import { copySamplePacksToDirectory, loadAllSoundPacks, loadAllThemePacks } from '../packRepository'
import { ensureWorkspaceDirectories } from '../settingsRepository'
import type { IpcHandlerDeps } from './index'

export function registerPacksIpc({
  ipcMain,
  settingsRepo,
  getBuiltinResourcesSubdir
}: IpcHandlerDeps): void {
  registerTypedIpcHandler(ipcMain, 'listThemePacks', () => {
    const current = settingsRepo.load()
    const paths = ensureWorkspaceDirectories(current.workspaceDir)
    return loadAllThemePacks(getBuiltinResourcesSubdir('themes'), paths.themes)
  })

  registerTypedIpcHandler(ipcMain, 'listSoundPacks', () => {
    const current = settingsRepo.load()
    const paths = ensureWorkspaceDirectories(current.workspaceDir)
    return loadAllSoundPacks(getBuiltinResourcesSubdir('sounds'), paths.sounds)
  })

  registerTypedIpcHandler(ipcMain, 'restoreSamplePacks', (kind) => {
    if (kind !== 'themes' && kind !== 'sounds') {
      throw new Error('不正なサンプルパック種別です')
    }
    const current = settingsRepo.load()
    const paths = ensureWorkspaceDirectories(current.workspaceDir)
    const sampleSubdir = join(getBuiltinResourcesSubdir('samples'), kind)
    const targetDir = kind === 'themes' ? paths.themes : paths.sounds
    copySamplePacksToDirectory(sampleSubdir, targetDir, { overwrite: true })
  })
}
