import { resolveTrackMaxPitch } from '@core/drumKits'
import {
  canRedo,
  canUndo,
  createHistory,
  redoHistory,
  undoHistory,
  type HistoryStack
} from '@core/history'
import { clamp, cloneNotesForPaste, getNotesEndTick, moveNotes } from '@core/musicMath'
import { canPasteNotesBetween, getTrackTypeSpec } from '@core/trackTypes'
import {
  DEFAULT_SOUND_PACK_ID,
  MAX_BARS,
  MAX_BPM,
  MIN_BPM,
  MIN_NOTE_DURATION_TICK,
  TICKS_PER_BAR,
  TRACK_PALETTE_SIZE,
  type Note,
  type Project,
  type Track
} from '@core/types'
import { toggleProjectSoundPackRefs } from '@packs/packMerger'
import { buildProjectSoundPatch, createId } from '../helpers'
import type { ProjectSlice, SliceRuntime, StoreGet, StoreSet } from '../types'

function mapTrack(
  tracks: readonly Track[],
  trackId: string,
  updater: (track: Track) => Track
): Track[] {
  return tracks.map((t) => (t.id === trackId ? updater(t) : t))
}

export function createProjectSlice(
  set: StoreSet,
  get: StoreGet,
  runtime: SliceRuntime,
  initialProject: Project
): ProjectSlice {
  const { commit, notifyProjectChanged } = runtime

  const applyHistoryTransition = (nextHistory: HistoryStack<Project>): void => {
    const { selectedTrackId, availableSoundPacks } = get()
    const tracks = nextHistory.present.tracks
    const nextSelectedTrackId = tracks.some((t) => t.id === selectedTrackId)
      ? selectedTrackId
      : (tracks[0]?.id ?? '')
    set({
      history: nextHistory,
      project: nextHistory.present,
      selectedTrackId: nextSelectedTrackId,
      selectedNoteIds: [],
      isDirty: true,
      ...buildProjectSoundPatch(nextHistory.present, availableSoundPacks)
    })
    notifyProjectChanged()
  }

  return {
    history: createHistory(initialProject),
    project: initialProject,

    setTitle: (title) => {
      const trimmed = title.trim()
      if (!trimmed || trimmed === get().project.title) return
      commit((p) => ({ ...p, title: trimmed }))
    },
    setBpm: (bpm) => {
      const next = clamp(Math.round(bpm), MIN_BPM, MAX_BPM)
      if (next === get().project.bpm) return
      commit((p) => ({ ...p, bpm: next }))
    },
    setBars: (bars) => {
      const next = clamp(Math.round(bars), 1, MAX_BARS)
      if (next === get().project.bars) return
      commit((p) => ({ ...p, bars: next }))
    },
    toggleLoop: () => commit((p) => ({ ...p, loopEnabled: !p.loopEnabled })),

    toggleProjectSoundPack: (packId) => {
      if (packId === DEFAULT_SOUND_PACK_ID) return
      const { availableSoundPacks } = get()
      commit((p) => toggleProjectSoundPackRefs(p, packId, availableSoundPacks))
    },

    addTrack: (type) => {
      const { project, mergedSounds } = get()
      const spec = getTrackTypeSpec(type)
      const matchingInst = mergedSounds.instruments.find((i) => i.type === type)
      const newTrack: Track = {
        id: createId('track'),
        name: `${spec.defaultNamePrefix} ${project.tracks.length + 1}`,
        type,
        instrumentId: matchingInst?.id ?? spec.defaultInstrumentId,
        colorIndex: project.tracks.length % TRACK_PALETTE_SIZE,
        volume: 0.78,
        muted: false,
        solo: false,
        notes: []
      }
      commit((p) => ({ ...p, tracks: [...p.tracks, newTrack] }))
      set({ selectedTrackId: newTrack.id, selectedNoteIds: [] })
    },

    removeTrack: (trackId) => {
      const { project, selectedTrackId } = get()
      if (project.tracks.length <= 1) return
      const remaining = project.tracks.filter((t) => t.id !== trackId)
      commit((p) => ({ ...p, tracks: remaining }))
      if (selectedTrackId === trackId) {
        set({ selectedTrackId: remaining[0]?.id ?? '', selectedNoteIds: [] })
      }
    },

    reorderTracks: (fromIndex, toIndex) => {
      const { tracks } = get().project
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= tracks.length ||
        toIndex >= tracks.length
      ) {
        return
      }
      commit((p) => {
        const nextTracks = [...p.tracks]
        const [moved] = nextTracks.splice(fromIndex, 1)
        if (!moved) return p
        nextTracks.splice(toIndex, 0, moved)
        return { ...p, tracks: nextTracks }
      })
    },

    updateTrack: (trackId, patch, options) => {
      const existing = get().project.tracks.find((t) => t.id === trackId)
      if (!existing) return
      const changed = (Object.keys(patch) as (keyof typeof patch)[]).some(
        (key) => patch[key] !== undefined && existing[key] !== patch[key]
      )
      if (!changed) return
      if (options?.recordHistory === false) {
        set((s) => ({
          project: {
            ...s.project,
            tracks: mapTrack(s.project.tracks, trackId, (t) => ({ ...t, ...patch }))
          }
        }))
        return
      }
      commit((p) => ({
        ...p,
        tracks: mapTrack(p.tracks, trackId, (t) => ({ ...t, ...patch }))
      }))
    },

    toggleMute: (trackId) => {
      commit((p) => ({
        ...p,
        tracks: mapTrack(p.tracks, trackId, (t) => ({ ...t, muted: !t.muted }))
      }))
    },

    toggleSolo: (trackId) => {
      commit((p) => ({
        ...p,
        tracks: mapTrack(p.tracks, trackId, (t) => ({ ...t, solo: !t.solo }))
      }))
    },

    addNote: (trackId, noteInput) => {
      const note: Note = { ...noteInput, id: createId('note') }
      const track = get().project.tracks.find((t) => t.id === trackId)
      commit((p) => ({
        ...p,
        tracks: mapTrack(p.tracks, trackId, (t) => ({ ...t, notes: [...t.notes, note] }))
      }))
      if (track && getTrackTypeSpec(track.type).remembersLastNoteDuration) {
        set({
          lastNoteDurationTick: Math.max(MIN_NOTE_DURATION_TICK, Math.round(note.durationTick))
        })
      }
      return note
    },

    updateNote: (trackId, noteId, patch, options) => {
      const track = get().project.tracks.find((t) => t.id === trackId)
      const applyPatch = (p: Project): Project => ({
        ...p,
        tracks: mapTrack(p.tracks, trackId, (t) => ({
          ...t,
          notes: t.notes.map((n) => (n.id === noteId ? { ...n, ...patch } : n))
        }))
      })
      if (options?.recordHistory === false) {
        const state = get()
        const nextProject = applyPatch(state.project)
        set({
          history: { ...state.history, present: nextProject },
          project: nextProject,
          isDirty: true
        })
        runtime.notifyProjectChanged()
      } else {
        commit(applyPatch)
      }
      if (
        track &&
        getTrackTypeSpec(track.type).remembersLastNoteDuration &&
        typeof patch.durationTick === 'number'
      ) {
        set({
          lastNoteDurationTick: Math.max(MIN_NOTE_DURATION_TICK, Math.round(patch.durationTick))
        })
      }
    },

    deleteNote: (trackId, noteId) => {
      commit((p) => ({
        ...p,
        tracks: mapTrack(p.tracks, trackId, (t) => ({
          ...t,
          notes: t.notes.filter((n) => n.id !== noteId)
        }))
      }))
      set((s) => ({ selectedNoteIds: s.selectedNoteIds.filter((id) => id !== noteId) }))
    },

    deleteSelectedNotes: () => {
      const { selectedTrackId, selectedNoteIds } = get()
      if (selectedNoteIds.length === 0) return
      const idSet = new Set(selectedNoteIds)
      commit((p) => ({
        ...p,
        tracks: mapTrack(p.tracks, selectedTrackId, (t) => ({
          ...t,
          notes: t.notes.filter((n) => !idSet.has(n.id))
        }))
      }))
      set({ selectedNoteIds: [] })
    },

    moveSelectedNotes: (deltaTick, deltaPitch) => {
      const { project, selectedTrackId, selectedNoteIds, mergedSounds } = get()
      if (selectedNoteIds.length === 0 || (deltaTick === 0 && deltaPitch === 0)) return null
      const track = project.tracks.find((t) => t.id === selectedTrackId)
      if (!track) return null
      const spec = getTrackTypeSpec(track.type)
      const minPitch = spec.minPitch
      const maxPitch = resolveTrackMaxPitch(track, mergedSounds.instruments)
      const maxTicks = project.bars * TICKS_PER_BAR
      const idSet = new Set(selectedNoteIds)

      const nextNotes = moveNotes(
        track.notes,
        idSet,
        deltaTick,
        deltaPitch,
        minPitch,
        maxPitch,
        maxTicks
      )
      const changed = nextNotes.some(
        (n, idx) =>
          n.startTick !== track.notes[idx]?.startTick || n.pitch !== track.notes[idx]?.pitch
      )
      if (!changed) return null

      commit((p) => ({
        ...p,
        tracks: mapTrack(p.tracks, selectedTrackId, (t) => ({ ...t, notes: nextNotes }))
      }))

      const anchorId = selectedNoteIds[0]
      return (
        nextNotes.find((n) => n.id === anchorId) ?? nextNotes.find((n) => idSet.has(n.id)) ?? null
      )
    },

    copySelectedNotes: () => {
      const { project, selectedTrackId, selectedNoteIds } = get()
      if (selectedNoteIds.length === 0) return
      const track = project.tracks.find((t) => t.id === selectedTrackId)
      if (!track) return
      const idSet = new Set(selectedNoteIds)
      const copied = track.notes.filter((n) => idSet.has(n.id)).map((n) => ({ ...n }))
      set({
        clipboardNotes: copied,
        clipboardTrackType: track.type,
        statusMessage: `${copied.length}個のノーツをコピーしました`
      })
    },

    pasteNotes: (targetTick) => {
      const { project, selectedTrackId, clipboardNotes, clipboardTrackType, mergedSounds } = get()
      if (clipboardNotes.length === 0) return null
      const targetTrack = project.tracks.find((t) => t.id === selectedTrackId)
      if (!targetTrack) return null
      if (
        clipboardTrackType !== null &&
        !canPasteNotesBetween(clipboardTrackType, targetTrack.type)
      ) {
        set({ statusMessage: '異なる種類のノーツはこのトラックにペーストできません' })
        return null
      }
      const targetSpec = getTrackTypeSpec(targetTrack.type)
      const maxPitch = resolveTrackMaxPitch(targetTrack, mergedSounds.instruments)
      const maxTicks = project.bars * TICKS_PER_BAR
      const pasted = cloneNotesForPaste(clipboardNotes, targetTick, maxTicks, () =>
        createId('note')
      ).map((note) => ({
        ...note,
        pitch: clamp(note.pitch, targetSpec.minPitch, maxPitch)
      }))
      const rawEndTick = getNotesEndTick(pasted)
      if (pasted.length === 0 || rawEndTick === null) return null
      commit((p) => ({
        ...p,
        tracks: mapTrack(p.tracks, selectedTrackId, (t) => ({
          ...t,
          notes: [...t.notes, ...pasted]
        }))
      }))
      set({
        selectedNoteIds: pasted.map((n) => n.id),
        statusMessage: `${pasted.length}個のノーツをペーストしました`
      })
      return Math.min(maxTicks, rawEndTick)
    },

    commitProjectSnapshot: (nextProject) => {
      commit(() => nextProject)
    },

    undo: () => {
      const { history } = get()
      if (!canUndo(history)) return
      applyHistoryTransition(undoHistory(history))
    },

    redo: () => {
      const { history } = get()
      if (!canRedo(history)) return
      applyHistoryTransition(redoHistory(history))
    },

    canUndo: () => canUndo(get().history),
    canRedo: () => canRedo(get().history)
  }
}
