import type { StoreApi } from 'zustand/vanilla'
import type { CodecRegistry } from '@codecs/CodecRegistry'
import type { HistoryStack } from '@core/history'
import type {
  AppSettings,
  GridDivision,
  MergedSoundConfig,
  MergedThemeConfig,
  Note,
  Project,
  ProjectSummary,
  SoundPack,
  ThemePack,
  Track,
  TrackType,
  VisualizerPack,
  WorkspaceFolderTarget
} from '@core/types'
import type { SaveStrategyRegistry } from '@persistence/SaveStrategyRegistry'
import type { LeaveDecision, SaveContext } from '@persistence/types'
import type { PlatformAdapter, SamplePackKind } from '@platform/types'
import type { CheckForUpdatesOptions, UpdateState } from '@platform/updater'

export type PianoRollToolMode = 'draw' | 'select'

export type ViewMode = 'home' | 'edit' | 'stage'

export type SettingsTabId = 'themes' | 'visualizer' | 'sounds' | 'editor' | 'storage' | 'update'

export interface PianoRollScrollState {
  left: number
  /** null means not yet positioned for the current track (auto-center C4 on synth tracks) */
  top: number | null
}

export interface UnsavedChangesPrompt {
  message: string
  saveLabel: string
  discardLabel: string
  resolve: (decision: LeaveDecision) => void
}

export interface UiSlice {
  selectedTrackId: string
  selectedNoteIds: string[]
  clipboardNotes: Note[]
  clipboardTrackType: TrackType | null
  gridDivision: GridDivision
  pxPerBeat: number
  pianoRollToolMode: PianoRollToolMode
  pianoRollScroll: PianoRollScrollState
  pendingScrollToPlayhead: boolean
  lastNoteDurationTick: number
  viewMode: ViewMode
  settingsOpen: boolean
  settingsInitialTab: SettingsTabId | null
  versionsModalOpen: boolean
  createVersionModalOpen: boolean
  hintsModalOpen: boolean
  isPlaying: boolean
  statusMessage: string | null
  selectedHomeProjectPath: string | null
  unsavedPrompt: UnsavedChangesPrompt | null

  setSelectedHomeProjectPath(filePath: string | null): void
  requestLeaveDecision(prompt: Omit<UnsavedChangesPrompt, 'resolve'>): Promise<LeaveDecision>
  resolveLeaveDecision(decision: LeaveDecision): void
  setViewMode(mode: ViewMode): void
  setSettingsOpen(open: boolean, initialTabId?: SettingsTabId): void
  setVersionsModalOpen(open: boolean): void
  setCreateVersionModalOpen(open: boolean): void
  setHintsModalOpen(open: boolean): void
  setGridDivision(division: GridDivision): void
  setPxPerBeat(pxPerBeat: number): void
  setPianoRollToolMode(mode: PianoRollToolMode): void
  setPianoRollScroll(scroll: PianoRollScrollState): void
  consumeScrollToPlayhead(): void
  setLastNoteDurationTick(ticks: number): void
  setIsPlaying(playing: boolean): void
  setSelectedTrackId(trackId: string): void
  setSelectedNoteIds(noteIds: string[]): void
  selectAllNotes(): void
  clearStatusMessage(): void
}

export interface SettingsSlice {
  settings: AppSettings
  availableThemePacks: ThemePack[]
  mergedTheme: MergedThemeConfig
  availableSoundPacks: SoundPack[]
  mergedSounds: MergedSoundConfig
  availableVisualizerPacks: VisualizerPack[]
  visualizerReloadNonce: number

  reloadThemePacks(): Promise<void>
  reloadSoundPacks(): Promise<void>
  reloadVisualizerPacks(): Promise<void>
  restoreSamplePacks(kind: SamplePackKind): Promise<void>
  updateSettings(patch: Partial<AppSettings>): Promise<void>
  chooseWorkspaceDir(): Promise<void>
  openFolder(target: WorkspaceFolderTarget): Promise<void>
}

export interface ProjectSlice {
  history: HistoryStack<Project>
  project: Project

  setTitle(title: string): void
  setBpm(bpm: number): void
  setBars(bars: number): void
  toggleLoop(): void
  toggleProjectSoundPack(packId: string): void
  addTrack(type: TrackType): void
  removeTrack(trackId: string): void
  reorderTracks(fromIndex: number, toIndex: number): void
  updateTrack(
    trackId: string,
    patch: Partial<Omit<Track, 'id' | 'notes'>>,
    options?: { recordHistory?: boolean }
  ): void
  toggleMute(trackId: string): void
  toggleSolo(trackId: string): void

  addNote(trackId: string, note: Omit<Note, 'id'>): Note
  updateNote(
    trackId: string,
    noteId: string,
    patch: Partial<Omit<Note, 'id'>>,
    options?: { recordHistory?: boolean }
  ): void
  deleteSelectedNotes(): void
  deleteNote(trackId: string, noteId: string): void
  moveSelectedNotes(deltaTick: number, deltaPitch: number): Note | null
  copySelectedNotes(): void
  pasteNotes(targetTick: number): number | null
  commitProjectSnapshot(nextProject: Project): void

  createProjectVersion(name: string): boolean
  switchProjectVersion(versionId: string): boolean
  renameProjectVersion(versionId: string, name: string): boolean
  deleteProjectVersion(versionId: string): boolean

  undo(): void
  redo(): void
  canUndo(): boolean
  canRedo(): boolean
}

export interface WorkspaceSlice {
  isInitialized: boolean
  isAutoSaving: boolean
  currentFilePath: string | null
  isDirty: boolean
  workspaceProjects: ProjectSummary[]

  initialize(): Promise<void>
  refreshWorkspaceProjects(): Promise<void>
  openWorkspaceProject(filePath: string): Promise<boolean>
  createWorkspaceProject(
    template: 'empty' | 'demo',
    options?: { openImmediately?: boolean }
  ): Promise<ProjectSummary | null>
  renameWorkspaceProject(filePath: string, newTitle: string): Promise<boolean>
  duplicateWorkspaceProject(filePath: string): Promise<ProjectSummary | null>
  deleteWorkspaceProject(filePath: string): Promise<boolean>
  prepareLeaveCurrentProject(askDecision: () => Promise<LeaveDecision>): Promise<boolean>
  returnToHome(askDecision: () => Promise<LeaveDecision>): Promise<boolean>

  saveProject(): Promise<boolean>
  saveProjectQuietly(): Promise<boolean>
  saveProjectAs(): Promise<boolean>
  openProject(): Promise<boolean>
  newProject(): void
}

export interface UpdateSlice {
  updateState: UpdateState
  updateBannerDismissed: boolean

  initUpdater(): Promise<() => void>
  checkForUpdates(options?: CheckForUpdatesOptions): Promise<void>
  downloadUpdate(): Promise<void>
  cancelUpdateDownload(): Promise<void>
  applyUpdate(askDecision: () => Promise<LeaveDecision>): Promise<boolean>
  openReleasePage(): Promise<void>
  dismissUpdateBanner(): void
}

export type ProjectStoreState = UiSlice &
  SettingsSlice &
  ProjectSlice &
  WorkspaceSlice &
  UpdateSlice

export interface ProjectStoreDeps {
  platform: PlatformAdapter
  codecs: CodecRegistry
  saveStrategies?: SaveStrategyRegistry
  onThemeChanged?: (merged: MergedThemeConfig) => void
}

export type StoreSet = StoreApi<ProjectStoreState>['setState']
export type StoreGet = StoreApi<ProjectStoreState>['getState']

export interface SliceRuntime {
  deps: ProjectStoreDeps
  saveStrategies: SaveStrategyRegistry
  createSaveContext: (askLeaveDecision: () => Promise<LeaveDecision>) => SaveContext
  notifyProjectChanged: () => void
  commit: (updater: (prev: Project) => Project) => void
}
