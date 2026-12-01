import { createDefaultAppSettings, type AppSettings } from '@core/types'
import {
  applyVisualizerThemeDependencies,
  mergeThemePacks,
  resolveProjectSounds,
  resolveVisualizerPack
} from '@packs/packMerger'
import type { SamplePackKind } from '@platform/types'
import { formatError, INITIAL_MERGED_SOUNDS, INITIAL_MERGED_THEME } from '../helpers'
import type { SettingsSlice, SliceRuntime, StoreGet, StoreSet } from '../types'

const RELOAD_SUCCESS_MESSAGES: Record<SamplePackKind, string> = {
  themes: 'テーマパックを再読み込みしました',
  sounds: '音源パックを再読み込みしました',
  visualizers: 'ビジュアライザパックを再読み込みしました'
}

const RESTORE_SUCCESS_MESSAGES: Record<SamplePackKind, string> = {
  themes: 'サンプルテーマを再生成しました',
  sounds: 'サンプル音源を再生成しました',
  visualizers: 'サンプルビジュアライザを再生成しました'
}

export function createSettingsSlice(
  set: StoreSet,
  get: StoreGet,
  runtime: SliceRuntime
): SettingsSlice {
  const { deps, saveStrategies, notifyProjectChanged } = runtime

  const reloadPacksByKind = async (kind: SamplePackKind, statusMessage?: string): Promise<void> => {
    const messagePatch = statusMessage ? { statusMessage } : {}
    if (kind === 'themes') {
      const themePacks = await deps.platform.listThemePacks()
      const mergedTheme = mergeThemePacks(themePacks, get().settings.activeThemePackIds)
      set({
        availableThemePacks: themePacks,
        mergedTheme,
        ...messagePatch
      })
      deps.onThemeChanged?.(mergedTheme)
      return
    }
    if (kind === 'sounds') {
      const soundPacks = await deps.platform.listSoundPacks()
      const mergedSounds = resolveProjectSounds(get().project, soundPacks)
      set({
        availableSoundPacks: soundPacks,
        mergedSounds,
        ...messagePatch
      })
      return
    }
    const visualizerPacks = await deps.platform.listVisualizerPacks()
    set((state) => ({
      availableVisualizerPacks: visualizerPacks,
      visualizerReloadNonce: state.visualizerReloadNonce + 1,
      ...messagePatch
    }))
  }

  const runPackReload = async (kind: SamplePackKind): Promise<void> => {
    try {
      await reloadPacksByKind(kind, RELOAD_SUCCESS_MESSAGES[kind])
    } catch (err) {
      set({ statusMessage: `パックの再読み込みに失敗しました: ${formatError(err)}` })
    }
  }

  return {
    settings: createDefaultAppSettings(),
    availableThemePacks: [],
    mergedTheme: INITIAL_MERGED_THEME,
    availableSoundPacks: [],
    mergedSounds: INITIAL_MERGED_SOUNDS,
    availableVisualizerPacks: [],
    visualizerReloadNonce: 0,

    reloadThemePacks: () => runPackReload('themes'),
    reloadSoundPacks: () => runPackReload('sounds'),
    reloadVisualizerPacks: () => runPackReload('visualizers'),

    async restoreSamplePacks(kind) {
      try {
        await deps.platform.restoreSamplePacks(kind)
        await reloadPacksByKind(kind, RESTORE_SUCCESS_MESSAGES[kind])
      } catch (err) {
        set({ statusMessage: `サンプルパックの再生成に失敗しました: ${formatError(err)}` })
      }
    },

    async updateSettings(patch) {
      const { settings, availableThemePacks, availableVisualizerPacks } = get()
      if (patch.saveMode !== undefined) {
        saveStrategies.disposeAll()
      }

      const nextSettings: AppSettings = { ...settings, ...patch }
      const statePatch: Partial<SettingsSlice> = {}
      let shouldRecomputeTheme = patch.activeThemePackIds !== undefined

      if (patch.visualizerRendererId !== undefined && availableVisualizerPacks.length > 0) {
        const prevPack = resolveVisualizerPack(
          availableVisualizerPacks,
          settings.visualizerRendererId
        )
        const nextPack = resolveVisualizerPack(availableVisualizerPacks, patch.visualizerRendererId)
        if (nextPack) {
          nextSettings.visualizerRendererId = nextPack.meta.id
        }

        if (patch.activeThemePackIds === undefined) {
          const nextThemeIds = applyVisualizerThemeDependencies(
            settings.activeThemePackIds,
            availableThemePacks,
            prevPack?.requiredThemePackIds,
            nextPack?.requiredThemePackIds
          )
          const changed =
            nextThemeIds.length !== settings.activeThemePackIds.length ||
            nextThemeIds.some((id, idx) => id !== settings.activeThemePackIds[idx])
          if (changed) {
            nextSettings.activeThemePackIds = nextThemeIds
            shouldRecomputeTheme = true
          }
        }
      }

      if (shouldRecomputeTheme) {
        const mergedTheme = mergeThemePacks(availableThemePacks, nextSettings.activeThemePackIds)
        nextSettings.activeThemePackIds = mergedTheme.activeThemePackIds
        statePatch.mergedTheme = mergedTheme
      }

      try {
        await deps.platform.saveSettings(nextSettings)
      } catch (err) {
        set({ statusMessage: `設定の保存に失敗しました: ${formatError(err)}` })
        return
      }

      set({ ...statePatch, settings: nextSettings })

      if (statePatch.mergedTheme) {
        deps.onThemeChanged?.(statePatch.mergedTheme)
      }
      if (patch.saveMode !== undefined && get().isDirty && get().currentFilePath) {
        notifyProjectChanged()
      }
    },

    async chooseWorkspaceDir() {
      try {
        const chosen = await deps.platform.chooseWorkspaceDir()
        if (!chosen) return
        await get().updateSettings({ workspaceDir: chosen })
        await Promise.all([
          reloadPacksByKind('themes'),
          reloadPacksByKind('sounds'),
          reloadPacksByKind('visualizers'),
          get().refreshWorkspaceProjects()
        ])
        set({ statusMessage: '保存先フォルダを変更しました' })
      } catch (err) {
        set({ statusMessage: `保存先フォルダの変更に失敗しました: ${formatError(err)}` })
      }
    },

    async openFolder(target) {
      try {
        await deps.platform.openFolder(target)
      } catch (err) {
        set({ statusMessage: `フォルダを開けませんでした: ${formatError(err)}` })
      }
    }
  }
}
