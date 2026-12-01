import type { CheckForUpdatesOptions, UpdateState } from '@platform/updater'
import { formatError } from '../helpers'
import type { SliceRuntime, StoreGet, StoreSet, UpdateSlice } from '../types'

const INITIAL_UPDATE_STATE: UpdateState = {
  currentVersion: '',
  mode: 'unsupported',
  platform: '',
  arch: '',
  status: 'idle'
}

export function createUpdateSlice(
  set: StoreSet,
  get: StoreGet,
  runtime: SliceRuntime
): UpdateSlice {
  const { deps } = runtime

  return {
    updateState: INITIAL_UPDATE_STATE,
    updateBannerDismissed: false,

    async initUpdater() {
      const unsubscribe = deps.platform.onUpdateStateChanged((next) => {
        set((prev) => ({
          updateState: next,
          updateBannerDismissed:
            next.latestVersion && next.latestVersion !== prev.updateState.latestVersion
              ? false
              : prev.updateBannerDismissed
        }))
      })

      try {
        const initial = await deps.platform.getUpdateState()
        set({ updateState: initial })
      } catch {
        // Keep fallback unsupported state if updater IPC is unavailable
      }

      return unsubscribe
    },

    async checkForUpdates(options?: CheckForUpdatesOptions) {
      try {
        const next = await deps.platform.checkForUpdates(options)
        set((prev) => ({
          updateState: next,
          updateBannerDismissed: next.status === 'available' ? false : prev.updateBannerDismissed,
          ...(options?.silent !== true && next.status === 'up-to-date'
            ? { statusMessage: '最新バージョンです' }
            : {})
        }))
      } catch (err) {
        if (options?.silent === true) return
        set((prev) => ({
          updateState: {
            ...prev.updateState,
            status: 'error',
            errorMessage: formatError(err)
          }
        }))
      }
    },

    async downloadUpdate() {
      try {
        const next = await deps.platform.downloadUpdate()
        set({ updateState: next })
      } catch (err) {
        set((prev) => ({
          updateState: {
            ...prev.updateState,
            status: 'error',
            errorMessage: formatError(err)
          }
        }))
      }
    },

    async cancelUpdateDownload() {
      try {
        const next = await deps.platform.cancelUpdateDownload()
        set({
          updateState: next,
          statusMessage: 'ダウンロードをキャンセルしました'
        })
      } catch (err) {
        set({ statusMessage: `キャンセル失敗: ${formatError(err)}` })
      }
    },

    async applyUpdate(askDecision) {
      const { updateState, viewMode } = get()
      if (updateState.mode === 'auto' && viewMode !== 'home') {
        const canLeave = await get().prepareLeaveCurrentProject(askDecision)
        if (!canLeave) return false
      }

      try {
        await deps.platform.applyUpdate()
        if (updateState.mode === 'assisted') {
          set({
            statusMessage:
              updateState.platform === 'win32'
                ? 'ダウンロード先フォルダを開きました'
                : 'インストーラー (.dmg) を開きました'
          })
        }
        return true
      } catch (err) {
        set({ statusMessage: `アップデートの適用に失敗しました: ${formatError(err)}` })
        return false
      }
    },

    async openReleasePage() {
      try {
        await deps.platform.openReleasePage()
      } catch (err) {
        set({ statusMessage: `リリースページを開けませんでした: ${formatError(err)}` })
      }
    },

    dismissUpdateBanner() {
      set({ updateBannerDismissed: true })
    }
  }
}
