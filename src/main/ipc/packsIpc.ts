import { join } from 'path'
import { registerTypedIpcHandler } from '@platform/ipcContract'
import {
  copySamplePacksToDirectory,
  loadAllSoundPacks,
  loadAllThemePacks,
  loadAllVisualizerPacks
} from '../packRepository'
import { ensureWorkspaceDirectories } from '../settingsRepository'
import type { IpcHandlerDeps } from './index'

export function registerPacksIpc({
  ipcMain,
  settingsRepo,
  getBuiltinResourcesSubdir,
  onVisualizerPacksLoaded,
  onThemeAppearanceChanged
}: IpcHandlerDeps): void {
  registerTypedIpcHandler(ipcMain, 'listThemePacks', () => {
    const current = settingsRepo.load()
    const paths = ensureWorkspaceDirectories(current.workspaceDir)
    const packs = loadAllThemePacks(getBuiltinResourcesSubdir('themes'), paths.themes)
    onThemeAppearanceChanged?.(current, packs)
    return packs
  })

  registerTypedIpcHandler(ipcMain, 'listSoundPacks', () => {
    const current = settingsRepo.load()
    const paths = ensureWorkspaceDirectories(current.workspaceDir)
    return loadAllSoundPacks(getBuiltinResourcesSubdir('sounds'), paths.sounds)
  })

  registerTypedIpcHandler(ipcMain, 'listVisualizerPacks', () => {
    const current = settingsRepo.load()
    const paths = ensureWorkspaceDirectories(current.workspaceDir)
    const packs = loadAllVisualizerPacks(
      getBuiltinResourcesSubdir('visualizers'),
      paths.visualizers
    )
    onVisualizerPacksLoaded?.(packs)
    return packs
  })

  registerTypedIpcHandler(ipcMain, 'restoreSamplePacks', (kind) => {
    if (kind !== 'themes' && kind !== 'sounds' && kind !== 'visualizers') {
      throw new Error('不正なサンプルパック種別です')
    }
    const current = settingsRepo.load()
    const paths = ensureWorkspaceDirectories(current.workspaceDir)
    const sampleSubdir = join(getBuiltinResourcesSubdir('samples'), kind)
    const targetDir =
      kind === 'themes' ? paths.themes : kind === 'sounds' ? paths.sounds : paths.visualizers
    copySamplePacksToDirectory(sampleSubdir, targetDir, { overwrite: true })
  })
}
