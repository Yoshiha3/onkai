import { createHistory, pushHistory } from '@core/history'
import { clamp } from '@core/musicMath'
import {
  DEFAULT_SOUND_PACK_ID,
  DEFAULT_THEME_PACK_ID,
  type MergedSoundConfig,
  type MergedThemeConfig,
  type Project,
  type SoundPack
} from '@core/types'
import { ensureProjectVersions, syncActiveVersion } from '@core/versions'
import {
  EMPTY_MERGED_TEXTURES,
  FALLBACK_VISUALIZER_PRESET,
  resolveProjectSounds
} from '@packs/packMerger'
import type { SaveStrategyRegistry } from '@persistence/SaveStrategyRegistry'
import type { LeaveDecision, SaveContext } from '@persistence/types'
import type { ProjectStoreDeps, ProjectStoreState, SliceRuntime, StoreGet, StoreSet } from './types'

export const DEFAULT_PX_PER_BEAT = 84
export const MIN_PX_PER_BEAT = 32
export const MAX_PX_PER_BEAT = 240

export function clampPxPerBeat(pxPerBeat: number): number {
  return Math.round(clamp(pxPerBeat, MIN_PX_PER_BEAT, MAX_PX_PER_BEAT) * 100) / 100
}

let idCounter = 1

export function createId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${idCounter++}`
}

export function formatError(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

export function sanitizeFileName(rawTitle: string): string {
  return (rawTitle.trim() || 'untitled').replace(/[\\/:*?"<>|]/g, '_')
}

export function haveProjectSoundDepsChanged(prev: Project, next: Project): boolean {
  if (prev.soundPacks !== next.soundPacks) {
    const prevRefs = prev.soundPacks ?? []
    const nextRefs = next.soundPacks ?? []
    if (prevRefs.length !== nextRefs.length) return true
    for (let i = 0; i < prevRefs.length; i++) {
      if (
        prevRefs[i].id !== nextRefs[i].id ||
        prevRefs[i].name !== nextRefs[i].name ||
        prevRefs[i].version !== nextRefs[i].version
      ) {
        return true
      }
    }
  }

  if (prev.tracks !== next.tracks) {
    if (prev.tracks.length !== next.tracks.length) return true
    for (let i = 0; i < prev.tracks.length; i++) {
      if (prev.tracks[i].instrumentId !== next.tracks[i].instrumentId) {
        return true
      }
    }
  }

  return false
}

export function buildProjectSoundPatch(
  project: Project,
  availableSoundPacks: readonly SoundPack[],
  prevProject?: Project
): Partial<Pick<ProjectStoreState, 'mergedSounds'>> {
  if (availableSoundPacks.length === 0) return {}
  if (prevProject && !haveProjectSoundDepsChanged(prevProject, project)) return {}
  return { mergedSounds: resolveProjectSounds(project, availableSoundPacks) }
}

export type LoadedProjectState = Pick<
  ProjectStoreState,
  | 'history'
  | 'project'
  | 'selectedTrackId'
  | 'selectedNoteIds'
  | 'clipboardNotes'
  | 'clipboardTrackType'
  | 'pianoRollScroll'
  | 'pendingScrollToPlayhead'
  | 'currentFilePath'
  | 'isDirty'
  | 'viewMode'
  | 'versionsModalOpen'
  | 'createVersionModalOpen'
  | 'hintsModalOpen'
>

export function buildLoadedProjectState(
  project: Project,
  filePath: string | null
): LoadedProjectState {
  const normalized = ensureProjectVersions(project)
  return {
    history: createHistory(normalized),
    project: normalized,
    selectedTrackId: normalized.tracks[0]?.id ?? '',
    selectedNoteIds: [],
    clipboardNotes: [],
    clipboardTrackType: null,
    pianoRollScroll: { left: 0, top: null },
    pendingScrollToPlayhead: false,
    currentFilePath: filePath,
    isDirty: false,
    viewMode: 'edit',
    versionsModalOpen: false,
    createVersionModalOpen: false,
    hintsModalOpen: false
  }
}

export const INITIAL_MERGED_THEME: MergedThemeConfig = {
  activeThemePackIds: [DEFAULT_THEME_PACK_ID],
  tokens: {},
  overrideCss: '',
  visualizer: FALLBACK_VISUALIZER_PRESET,
  textures: EMPTY_MERGED_TEXTURES
}

export const INITIAL_MERGED_SOUNDS: MergedSoundConfig = {
  activeSoundPackIds: [DEFAULT_SOUND_PACK_ID],
  instruments: [
    {
      id: 'soft-sine',
      name: 'Soft Sine',
      type: 'synth',
      synth: { waveform: 'sine', attack: 0.012, decay: 0.18, sustain: 0.55, release: 0.22 }
    },
    { id: 'basic-kit', name: 'Basic Rhythm Kit', type: 'drum' }
  ],
  missingSoundPacks: []
}

export function createSliceRuntime(
  set: StoreSet,
  get: StoreGet,
  deps: ProjectStoreDeps,
  saveStrategies: SaveStrategyRegistry
): SliceRuntime {
  const createSaveContext = (askLeaveDecision: () => Promise<LeaveDecision>): SaveContext => ({
    get hasFilePath() {
      return Boolean(get().currentFilePath)
    },
    get isDirty() {
      return get().isDirty
    },
    saveQuietly: () => get().saveProjectQuietly(),
    saveExplicitly: () => get().saveProject(),
    askLeaveDecision
  })

  const notifyProjectChanged = (): void => {
    const strategy = saveStrategies.get(get().settings.saveMode)
    strategy.onProjectChanged(() => createSaveContext(async () => 'cancel'))
  }

  const commit = (updater: (prev: Project) => Project): void => {
    const state = get()
    const nextProject = syncActiveVersion(updater(state.project))
    const nextHistory = pushHistory(state.history, nextProject)
    set({
      history: nextHistory,
      project: nextProject,
      isDirty: true,
      ...buildProjectSoundPatch(nextProject, state.availableSoundPacks, state.project)
    })
    notifyProjectChanged()
  }

  return {
    deps,
    saveStrategies,
    createSaveContext,
    notifyProjectChanged,
    commit
  }
}
