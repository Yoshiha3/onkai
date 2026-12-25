import { useEffect, useLayoutEffect, useRef } from 'react'
import { applyPackTheme } from '@packs/themeApplier'
import { requestNewProject, togglePlayPause } from './actions'
import { audioEngine } from './audioContext'
import { CreateVersionModal } from './components/CreateVersionModal'
import { HintsModal } from './components/HintsModal'
import { HomeView } from './components/HomeView'
import { PianoRoll } from './components/PianoRoll'
import { SettingsModal } from './components/SettingsModal'
import { StageVisualizer } from './components/StageVisualizer'
import { TrackList } from './components/TrackList'
import { TransportBar } from './components/TransportBar'
import { UnsavedChangesModal } from './components/UnsavedChangesModal'
import { VersionListModal } from './components/VersionListModal'
import { dispatchKeyboardShortcut, isImeComposing, isTextInputTarget } from './shortcuts'
import { defaultSaveStrategyRegistry, projectStore, useProjectStore } from './store/useProjectStore'
import styles from './App.module.css'

export function App() {
  const viewMode = useProjectStore((s) => s.viewMode)
  const isInitialized = useProjectStore((s) => s.isInitialized)
  const mergedTheme = useProjectStore((s) => s.mergedTheme)
  const missingSoundPacks = useProjectStore((s) => s.mergedSounds.missingSoundPacks)
  const openFolder = useProjectStore((s) => s.openFolder)
  const reloadSoundPacks = useProjectStore((s) => s.reloadSoundPacks)
  const statusMessage = useProjectStore((s) => s.statusMessage)
  const clearStatusMessage = useProjectStore((s) => s.clearStatusMessage)
  const workspaceDir = useProjectStore((s) => s.settings.workspaceDir)
  const autoCheckUpdates = useProjectStore((s) => s.settings.autoCheckUpdates)
  const updateMode = useProjectStore((s) => s.updateState.mode)
  const startupUpdateCheckedRef = useRef(false)

  useEffect(() => {
    void projectStore.getState().initialize()
  }, [])

  useEffect(() => {
    let disposed = false
    let unsubscribe: (() => void) | undefined
    void projectStore
      .getState()
      .initUpdater()
      .then((unsub) => {
        if (disposed) {
          unsub()
        } else {
          unsubscribe = unsub
        }
      })
    return () => {
      disposed = true
      unsubscribe?.()
    }
  }, [])

  useEffect(() => {
    if (
      startupUpdateCheckedRef.current ||
      !workspaceDir ||
      !autoCheckUpdates ||
      updateMode === 'unsupported'
    ) {
      return
    }
    const timer = setTimeout(() => {
      if (startupUpdateCheckedRef.current) return
      startupUpdateCheckedRef.current = true
      void projectStore.getState().checkForUpdates({ silent: true })
    }, 3000)
    return () => clearTimeout(timer)
  }, [workspaceDir, autoCheckUpdates, updateMode])

  useLayoutEffect(() => {
    if (!isInitialized) return
    applyPackTheme(mergedTheme)
  }, [isInitialized, mergedTheme])

  useEffect(() => {
    if (!statusMessage) return
    const timer = setTimeout(() => clearStatusMessage(), 2800)
    return () => clearTimeout(timer)
  }, [statusMessage, clearStatusMessage])

  // Flush auto-save or guard unsaved changes before closing window
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent): void => {
      const state = projectStore.getState()
      if (state.viewMode === 'home' || !state.isDirty) return
      const strategy = defaultSaveStrategyRegistry.get(state.settings.saveMode)
      if (strategy.flushesSilentlyOnClose && state.currentFilePath) {
        void state.saveProjectQuietly()
        return
      }
      e.preventDefault()
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [])

  // Show button focus rings only during explicit Tab navigation, never after mouse clicks or shortcuts
  useEffect(() => {
    const onPointerDown = (): void => {
      delete document.documentElement.dataset.keyboardNav
    }
    const onTabKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Tab') {
        document.documentElement.dataset.keyboardNav = 'true'
      }
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onTabKeyDown, true)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onTabKeyDown, true)
    }
  }, [])

  // Global keyboard shortcuts (declarative table in shortcuts.ts)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (isImeComposing(e)) return
      const isTextInput = isTextInputTarget(e.target)

      const result = dispatchKeyboardShortcut(
        {
          key: e.key,
          code: e.code,
          metaKey: e.metaKey,
          ctrlKey: e.ctrlKey,
          shiftKey: e.shiftKey,
          isTextInput
        },
        {
          state: projectStore.getState(),
          actions: {
            togglePlayPause,
            requestNewProject,
            getCurrentTick: () => audioEngine.getCurrentTick(),
            seek: (tick) => audioEngine.seek(tick),
            previewNote: (track, pitch, durationSeconds) =>
              audioEngine.previewNote(track, pitch, durationSeconds)
          }
        }
      )
      if (result.matched) {
        delete document.documentElement.dataset.keyboardNav
        if (document.activeElement instanceof HTMLButtonElement) {
          document.activeElement.blur()
        }
      }
      if (result.preventDefault) {
        e.preventDefault()
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  return (
    <div className={styles.shell}>
      {viewMode === 'home' ? (
        <HomeView />
      ) : viewMode === 'stage' ? (
        <StageVisualizer />
      ) : (
        <>
          <TransportBar />
          {missingSoundPacks.length > 0 && (
            <div
              className={styles.warningBanner}
              role="alert"
              data-testid="missing-sound-packs-banner"
            >
              <span className={styles.warningText}>
                不足している音源パック:{' '}
                {missingSoundPacks
                  .map((ref) => (ref.name ? `${ref.name} (${ref.id})` : ref.id))
                  .join(', ')}{' '}
                — 該当トラックは無音になります
              </span>
              <div className={styles.warningActions}>
                <button
                  type="button"
                  className={styles.warningBtn}
                  onClick={() => void openFolder('sounds')}
                  data-testid="missing-packs-open-folder-btn"
                >
                  音源フォルダを開く
                </button>
                <button
                  type="button"
                  className={styles.warningBtn}
                  onClick={() => void reloadSoundPacks()}
                  data-testid="missing-packs-reload-btn"
                >
                  再読み込み
                </button>
              </div>
            </div>
          )}
          <main className={styles.workspace}>
            <TrackList />
            <PianoRoll />
          </main>
        </>
      )}

      <SettingsModal />
      <VersionListModal />
      <CreateVersionModal />
      <HintsModal />
      <UnsavedChangesModal />

      {statusMessage && (
        <div className={styles.toast} data-testid="status-toast">
          {statusMessage}
        </div>
      )}
    </div>
  )
}
