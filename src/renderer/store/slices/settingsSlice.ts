import {
  DEFAULT_NOTE_DRAW_KEY,
  DEFAULT_NOTE_INPUT_MODE,
  DEFAULT_THEME_PACK_ID,
  DEFAULT_VISUALIZER_RENDERER_ID,
  type AppSettings
} from '@core/types'
import {
  applyVisualizerThemeDependencies,
  mergeThemePacks,
  resolveProjectSounds,
  resolveVisualizerPack
} from '@packs/packMerger'
import { INITIAL_MERGED_SOUNDS, INITIAL_MERGED_THEME } from '../helpers'
import type { SettingsSlice, SliceRuntime, StoreGet, StoreSet } from '../types'

export function createSettingsSlice(
  set: StoreSet,
  get: StoreGet,
  runtime: SliceRuntime
): SettingsSlice {
  const { deps, saveStrategies, notifyProjectChanged } = runtime

  return {
    settings: {
      workspaceDir: '',
      activeThemePackIds: [DEFAULT_THEME_PACK_ID],
      visualizerRendererId: DEFAULT_VISUALIZER_RENDERER_ID,
      noteLengthMode: 'last-used',
      noteInputMode: DEFAULT_NOTE_INPUT_MODE,
      noteDrawKey: DEFAULT_NOTE_DRAW_KEY,
      saveMode: 'auto',
      autoCheckUpdates: true
    },
    availableThemePacks: [],
    mergedTheme: INITIAL_MERGED_THEME,
    availableSoundPacks: [],
    mergedSounds: INITIAL_MERGED_SOUNDS,
    availableVisualizerPacks: [],
    visualizerReloadNonce: 0,

    async reloadThemePacks() {
      const themePacks = await deps.platform.listThemePacks()
      const { settings } = get()
      const mergedTheme = mergeThemePacks(themePacks, settings.activeThemePackIds)
      set({
        availableThemePacks: themePacks,
        mergedTheme,
        statusMessage: 'テーマパックを再読み込みしました'
      })
      deps.onThemeChanged?.(mergedTheme)
    },

    async reloadSoundPacks() {
      const soundPacks = await deps.platform.listSoundPacks()
      const mergedSounds = resolveProjectSounds(get().project, soundPacks)
      set({
        availableSoundPacks: soundPacks,
        mergedSounds,
        statusMessage: '音源パックを再読み込みしました'
      })
    },

    async reloadVisualizerPacks() {
      const visualizerPacks = await deps.platform.listVisualizerPacks()
      set((state) => ({
        availableVisualizerPacks: visualizerPacks,
        visualizerReloadNonce: state.visualizerReloadNonce + 1,
        statusMessage: 'ビジュアライザパックを再読み込みしました'
      }))
    },

    async restoreSamplePacks(kind) {
      await deps.platform.restoreSamplePacks(kind)
      if (kind === 'themes') {
        const themePacks = await deps.platform.listThemePacks()
        const mergedTheme = mergeThemePacks(themePacks, get().settings.activeThemePackIds)
        set({
          availableThemePacks: themePacks,
          mergedTheme,
          statusMessage: 'サンプルテーマを再生成しました'
        })
        deps.onThemeChanged?.(mergedTheme)
      } else if (kind === 'sounds') {
        const soundPacks = await deps.platform.listSoundPacks()
        const mergedSounds = resolveProjectSounds(get().project, soundPacks)
        set({
          availableSoundPacks: soundPacks,
          mergedSounds,
          statusMessage: 'サンプル音源を再生成しました'
        })
      } else {
        const visualizerPacks = await deps.platform.listVisualizerPacks()
        set((state) => ({
          availableVisualizerPacks: visualizerPacks,
          visualizerReloadNonce: state.visualizerReloadNonce + 1,
          statusMessage: 'サンプルビジュアライザを再生成しました'
        }))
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

      await deps.platform.saveSettings(nextSettings)
      set({ ...statePatch, settings: nextSettings })

      if (statePatch.mergedTheme) {
        deps.onThemeChanged?.(statePatch.mergedTheme)
      }
      if (patch.saveMode !== undefined && get().isDirty && get().currentFilePath) {
        notifyProjectChanged()
      }
    },

    async chooseWorkspaceDir() {
      const chosen = await deps.platform.chooseWorkspaceDir()
      if (!chosen) return
      await get().updateSettings({ workspaceDir: chosen })
      set({ statusMessage: '保存先フォルダを変更しました' })
      await get().reloadThemePacks()
      await get().reloadSoundPacks()
      await get().reloadVisualizerPacks()
      await get().refreshWorkspaceProjects()
    },

    async openFolder(target) {
      await deps.platform.openFolder(target)
    }
  }
}
