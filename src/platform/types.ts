import type {
  AppSettings,
  ProjectSummary,
  SoundPack,
  ThemePack,
  VisualizerPack,
  WorkspaceFolderTarget
} from '@core/types'
import type { CheckForUpdatesOptions, UpdateState } from './updater'

export interface SaveFileResult {
  canceled: boolean
  filePath?: string
}

export interface OpenFileResult {
  canceled: boolean
  filePath?: string
  content?: string
}

export interface FileFilter {
  name: string
  extensions: string[]
}

export interface SaveProjectFileOptions {
  suggestedName: string
  content: string
  filters: FileFilter[]
}

export interface OpenProjectFileOptions {
  filters: FileFilter[]
}

export interface ExportFileOptions {
  suggestedName: string
  filterName: string
  extension: string
  data: Uint8Array
}

export type SamplePackKind = 'themes' | 'sounds' | 'visualizers'

export interface PlatformInvokeAdapter {
  saveProjectFile(options: SaveProjectFileOptions): Promise<SaveFileResult>
  writeProjectFile(filePath: string, content: string): Promise<SaveFileResult>
  openProjectFile(options: OpenProjectFileOptions): Promise<OpenFileResult>
  saveExportFile(options: ExportFileOptions): Promise<SaveFileResult>
  loadSettings(): Promise<AppSettings>
  saveSettings(settings: AppSettings): Promise<AppSettings>
  chooseWorkspaceDir(): Promise<string | null>
  openFolder(target: WorkspaceFolderTarget): Promise<void>
  listThemePacks(): Promise<ThemePack[]>
  listSoundPacks(): Promise<SoundPack[]>
  listVisualizerPacks(): Promise<VisualizerPack[]>
  restoreSamplePacks(kind: SamplePackKind): Promise<void>
  listWorkspaceProjects(): Promise<ProjectSummary[]>
  readWorkspaceProject(filePath: string): Promise<OpenFileResult>
  createWorkspaceProject(baseTitle: string, content: string): Promise<ProjectSummary>
  renameWorkspaceProject(filePath: string, newTitle: string): Promise<ProjectSummary>
  duplicateWorkspaceProject(filePath: string): Promise<ProjectSummary>
  deleteWorkspaceProject(filePath: string): Promise<void>
  getUpdateState(): Promise<UpdateState>
  checkForUpdates(options?: CheckForUpdatesOptions): Promise<UpdateState>
  downloadUpdate(): Promise<UpdateState>
  cancelUpdateDownload(): Promise<UpdateState>
  applyUpdate(): Promise<void>
  openReleasePage(): Promise<void>
}

export interface PlatformEventAdapter {
  onUpdateStateChanged(listener: (state: UpdateState) => void): () => void
}

export type PlatformAdapter = PlatformInvokeAdapter & PlatformEventAdapter
