import { MIN_NOTE_DURATION_TICK, PPQN } from '@core/types'
import type { LeaveDecision } from '@persistence/types'
import { clampPxPerBeat, DEFAULT_PX_PER_BEAT } from '../helpers'
import type { StoreGet, StoreSet, UiSlice } from '../types'

export function createUiSlice(
  set: StoreSet,
  get: StoreGet,
  initialSelectedTrackId: string
): UiSlice {
  return {
    selectedTrackId: initialSelectedTrackId,
    selectedNoteIds: [],
    clipboardNotes: [],
    clipboardTrackType: null,
    gridDivision: '1/16',
    pxPerBeat: DEFAULT_PX_PER_BEAT,
    pianoRollToolMode: 'draw',
    pianoRollScroll: { left: 0, top: null },
    pendingScrollToPlayhead: false,
    lastNoteDurationTick: PPQN / 2,
    viewMode: 'home',
    settingsOpen: false,
    settingsInitialTab: null,
    versionsModalOpen: false,
    createVersionModalOpen: false,
    hintsModalOpen: false,
    isPlaying: false,
    statusMessage: null,
    selectedHomeProjectPath: null,
    unsavedPrompt: null,

    setSelectedHomeProjectPath: (selectedHomeProjectPath) => set({ selectedHomeProjectPath }),

    requestLeaveDecision(prompt) {
      const existing = get().unsavedPrompt
      if (existing) {
        existing.resolve('cancel')
      }
      return new Promise<LeaveDecision>((resolve) => {
        set({ unsavedPrompt: { ...prompt, resolve } })
      })
    },

    resolveLeaveDecision(decision) {
      const current = get().unsavedPrompt
      if (!current) return
      set({ unsavedPrompt: null })
      current.resolve(decision)
    },

    setViewMode: (viewMode) =>
      set((s) => ({
        viewMode,
        ...(viewMode !== 'edit'
          ? {
              versionsModalOpen: false,
              createVersionModalOpen: false,
              hintsModalOpen: false
            }
          : {}),
        pendingScrollToPlayhead:
          s.viewMode === 'stage' && viewMode === 'edit' ? true : s.pendingScrollToPlayhead
      })),
    setSettingsOpen: (settingsOpen, initialTabId) =>
      set({
        settingsOpen,
        settingsInitialTab: settingsOpen ? (initialTabId ?? null) : null
      }),
    setVersionsModalOpen: (versionsModalOpen) => set({ versionsModalOpen }),
    setCreateVersionModalOpen: (createVersionModalOpen) => set({ createVersionModalOpen }),
    setHintsModalOpen: (hintsModalOpen) => set({ hintsModalOpen }),
    setGridDivision: (gridDivision) => set({ gridDivision }),
    setPxPerBeat: (pxPerBeat) => set({ pxPerBeat: clampPxPerBeat(pxPerBeat) }),
    setPianoRollToolMode: (pianoRollToolMode) => set({ pianoRollToolMode }),
    setPianoRollScroll: (pianoRollScroll) => set({ pianoRollScroll }),
    consumeScrollToPlayhead: () => set({ pendingScrollToPlayhead: false }),
    setLastNoteDurationTick: (ticks) =>
      set({ lastNoteDurationTick: Math.max(MIN_NOTE_DURATION_TICK, Math.round(ticks)) }),
    setIsPlaying: (isPlaying) => set({ isPlaying }),
    setSelectedTrackId: (selectedTrackId) =>
      set((s) =>
        s.selectedTrackId === selectedTrackId
          ? { selectedTrackId, selectedNoteIds: [] }
          : {
              selectedTrackId,
              selectedNoteIds: [],
              pianoRollScroll: { left: s.pianoRollScroll.left, top: null }
            }
      ),
    setSelectedNoteIds: (selectedNoteIds) => set({ selectedNoteIds }),
    selectAllNotes: () => {
      const { project, selectedTrackId } = get()
      const track = project.tracks.find((t) => t.id === selectedTrackId)
      if (!track) return
      set({ selectedNoteIds: track.notes.map((n) => n.id) })
    },
    clearStatusMessage: () => set({ statusMessage: null })
  }
}
