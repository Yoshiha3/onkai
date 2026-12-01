import { afterEach, describe, expect, it, vi } from 'vitest'
import { ElectronPlatformAdapter } from '@platform/ElectronPlatformAdapter'
import type { PlatformAdapter } from '@platform/types'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('ElectronPlatformAdapter', () => {
  it('throws a clear error when window.onkai preload bridge is unavailable', () => {
    vi.stubGlobal('window', {})
    const adapter = new ElectronPlatformAdapter()
    expect(() => adapter.loadSettings()).toThrow('window.onkai')
  })

  it('delegates all PlatformAdapter methods to window.onkai', async () => {
    const sampleUpdateState = {
      currentVersion: '0.2.0',
      mode: 'assisted' as const,
      platform: 'darwin',
      arch: 'arm64',
      status: 'idle' as const
    }
    const bridge: PlatformAdapter = {
      saveProjectFile: vi.fn(async () => ({ canceled: false, filePath: '/p.json' })),
      writeProjectFile: vi.fn(async () => ({ canceled: false, filePath: '/p.json' })),
      openProjectFile: vi.fn(async () => ({ canceled: false, filePath: '/p.json', content: '{}' })),
      saveExportFile: vi.fn(async () => ({ canceled: false, filePath: '/a.wav' })),
      loadSettings: vi.fn(async () => ({
        workspaceDir: '/ws',
        activeThemePackIds: ['minimal-light'],
        visualizerRendererId: 'minimal-flow',
        noteLengthMode: 'last-used' as const,
        noteInputMode: 'click' as const,
        noteDrawKey: 'KeyA',
        saveMode: 'auto' as const,
        autoCheckUpdates: true
      })),
      saveSettings: vi.fn(async (s) => s),
      chooseWorkspaceDir: vi.fn(async () => '/new-ws'),
      openFolder: vi.fn(async () => {}),
      listThemePacks: vi.fn(async () => []),
      listSoundPacks: vi.fn(async () => []),
      listVisualizerPacks: vi.fn(async () => []),
      restoreSamplePacks: vi.fn(async () => {}),
      listWorkspaceProjects: vi.fn(async () => []),
      readWorkspaceProject: vi.fn(async () => ({ canceled: false, content: '{}' })),
      createWorkspaceProject: vi.fn(async () => ({
        filePath: '/p.json',
        fileName: 'p.json',
        title: 'p',
        bpm: 120,
        bars: 4,
        trackCount: 2,
        updatedAtMs: 1
      })),
      renameWorkspaceProject: vi.fn(async () => ({
        filePath: '/q.json',
        fileName: 'q.json',
        title: 'q',
        bpm: 120,
        bars: 4,
        trackCount: 2,
        updatedAtMs: 2
      })),
      duplicateWorkspaceProject: vi.fn(async () => ({
        filePath: '/p2.json',
        fileName: 'p2.json',
        title: 'p Copy',
        bpm: 120,
        bars: 4,
        trackCount: 2,
        updatedAtMs: 3
      })),
      deleteWorkspaceProject: vi.fn(async () => {}),
      getUpdateState: vi.fn(async () => sampleUpdateState),
      checkForUpdates: vi.fn(async () => sampleUpdateState),
      downloadUpdate: vi.fn(async () => sampleUpdateState),
      cancelUpdateDownload: vi.fn(async () => sampleUpdateState),
      applyUpdate: vi.fn(async () => {}),
      openReleasePage: vi.fn(async () => {}),
      onUpdateStateChanged: vi.fn(() => () => {})
    }

    vi.stubGlobal('window', { onkai: bridge })
    const adapter = new ElectronPlatformAdapter()

    await adapter.saveProjectFile({
      suggestedName: 'a.json',
      content: '{}',
      filters: [{ name: 'Onkai Project (.json)', extensions: ['json'] }]
    })
    await adapter.writeProjectFile('/a.json', '{}')
    await adapter.openProjectFile({
      filters: [{ name: 'Onkai Project (.json)', extensions: ['json'] }]
    })
    await adapter.saveExportFile({
      suggestedName: 'a.wav',
      filterName: 'WAV Audio',
      extension: 'wav',
      data: new Uint8Array([1])
    })
    const loaded = await adapter.loadSettings()
    await adapter.saveSettings(loaded)
    await adapter.chooseWorkspaceDir()
    await adapter.openFolder('projects')
    await adapter.listThemePacks()
    await adapter.listSoundPacks()
    await adapter.listVisualizerPacks()
    await adapter.restoreSamplePacks('sounds')
    await adapter.listWorkspaceProjects()
    await adapter.readWorkspaceProject('/p.json')
    await adapter.createWorkspaceProject('p', '{}')
    await adapter.renameWorkspaceProject('/p.json', 'q')
    await adapter.duplicateWorkspaceProject('/p.json')
    await adapter.deleteWorkspaceProject('/p.json')
    await adapter.getUpdateState()
    await adapter.checkForUpdates({ silent: true })
    await adapter.downloadUpdate()
    await adapter.cancelUpdateDownload()
    await adapter.applyUpdate()
    await adapter.openReleasePage()
    const unsubscribe = adapter.onUpdateStateChanged(() => {})
    unsubscribe()

    for (const fn of Object.values(bridge)) {
      expect(fn).toHaveBeenCalledTimes(1)
    }
  })
})
