import type {
  AppSettings,
  ProjectSummary,
  SoundPack,
  ThemePack,
  VisualizerPack,
  WorkspaceFolderTarget
} from '@core/types'
import type {
  ExportFileOptions,
  OpenFileResult,
  OpenProjectFileOptions,
  PlatformAdapter,
  SamplePackKind,
  SaveFileResult,
  SaveProjectFileOptions
} from './types'
import type { CheckForUpdatesOptions, UpdateState } from './updater'

declare global {
  interface Window {
    onkai?: PlatformAdapter
  }
}

export class ElectronPlatformAdapter implements PlatformAdapter {
  private get bridge(): PlatformAdapter {
    if (typeof window === 'undefined' || !window.onkai) {
      throw new Error('Electron preload bridge (window.onkai) is not available')
    }
    return window.onkai
  }

  saveProjectFile(options: SaveProjectFileOptions): Promise<SaveFileResult> {
    return this.bridge.saveProjectFile(options)
  }

  writeProjectFile(filePath: string, content: string): Promise<SaveFileResult> {
    return this.bridge.writeProjectFile(filePath, content)
  }

  openProjectFile(options: OpenProjectFileOptions): Promise<OpenFileResult> {
    return this.bridge.openProjectFile(options)
  }

  saveExportFile(options: ExportFileOptions): Promise<SaveFileResult> {
    return this.bridge.saveExportFile(options)
  }

  loadSettings(): Promise<AppSettings> {
    return this.bridge.loadSettings()
  }

  saveSettings(settings: AppSettings): Promise<AppSettings> {
    return this.bridge.saveSettings(settings)
  }

  chooseWorkspaceDir(): Promise<string | null> {
    return this.bridge.chooseWorkspaceDir()
  }

  openFolder(target: WorkspaceFolderTarget): Promise<void> {
    return this.bridge.openFolder(target)
  }

  listThemePacks(): Promise<ThemePack[]> {
    return this.bridge.listThemePacks()
  }

  listSoundPacks(): Promise<SoundPack[]> {
    return this.bridge.listSoundPacks()
  }

  listVisualizerPacks(): Promise<VisualizerPack[]> {
    return this.bridge.listVisualizerPacks()
  }

  restoreSamplePacks(kind: SamplePackKind): Promise<void> {
    return this.bridge.restoreSamplePacks(kind)
  }

  listWorkspaceProjects(): Promise<ProjectSummary[]> {
    return this.bridge.listWorkspaceProjects()
  }

  readWorkspaceProject(filePath: string): Promise<OpenFileResult> {
    return this.bridge.readWorkspaceProject(filePath)
  }

  createWorkspaceProject(baseTitle: string, content: string): Promise<ProjectSummary> {
    return this.bridge.createWorkspaceProject(baseTitle, content)
  }

  renameWorkspaceProject(filePath: string, newTitle: string): Promise<ProjectSummary> {
    return this.bridge.renameWorkspaceProject(filePath, newTitle)
  }

  duplicateWorkspaceProject(filePath: string): Promise<ProjectSummary> {
    return this.bridge.duplicateWorkspaceProject(filePath)
  }

  deleteWorkspaceProject(filePath: string): Promise<void> {
    return this.bridge.deleteWorkspaceProject(filePath)
  }

  getUpdateState(): Promise<UpdateState> {
    return this.bridge.getUpdateState()
  }

  checkForUpdates(options?: CheckForUpdatesOptions): Promise<UpdateState> {
    return this.bridge.checkForUpdates(options)
  }

  downloadUpdate(): Promise<UpdateState> {
    return this.bridge.downloadUpdate()
  }

  cancelUpdateDownload(): Promise<UpdateState> {
    return this.bridge.cancelUpdateDownload()
  }

  applyUpdate(): Promise<void> {
    return this.bridge.applyUpdate()
  }

  openReleasePage(): Promise<void> {
    return this.bridge.openReleasePage()
  }

  onUpdateStateChanged(listener: (state: UpdateState) => void): () => void {
    return this.bridge.onUpdateStateChanged(listener)
  }
}
