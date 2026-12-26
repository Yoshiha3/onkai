import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDefaultCodecRegistry } from '@codecs/CodecRegistry'
import {
  DRUM_LANES,
  MAX_BARS,
  type SoundPack,
  type ThemePack,
  type VisualizerPack
} from '@core/types'
import { createDefaultSaveStrategyRegistry } from '@persistence/SaveStrategyRegistry'
import { MemoryPlatformAdapter } from '@platform/MemoryPlatformAdapter'
import { buildLoadedProjectState, formatError } from '@renderer/store/helpers'
import { createProjectStore } from '@renderer/store/useProjectStore'

function createSampleThemePack(id: string, bg: string): ThemePack {
  return {
    meta: { id, name: id, version: '1.0.0', author: 'test', description: '' },
    source: 'user',
    path: `/themes/${id}`,
    tokens: { '--bg-app': bg },
    overrideCss: ''
  }
}

function createSampleSoundPack(id: string, instId: string): SoundPack {
  return {
    meta: { id, name: id, version: '1.0.0', author: 'test', description: '' },
    source: id === 'default-sounds' ? 'builtin' : 'user',
    path: `/sounds/${id}`,
    instruments: [
      {
        id: instId,
        name: instId,
        type: 'synth',
        synth: { waveform: 'triangle', attack: 0.01, decay: 0.1, sustain: 0.5, release: 0.2 }
      }
    ]
  }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('Store Slices: uiSlice', () => {
  it('updates UI state, clamps lastNoteDurationTick, and clears note selection on track switch', () => {
    const store = createProjectStore({
      platform: new MemoryPlatformAdapter(),
      codecs: createDefaultCodecRegistry()
    })

    store.getState().setViewMode('stage')
    store.getState().setSettingsOpen(true)
    store.getState().setGridDivision('1/24')
    store.getState().setIsPlaying(true)
    store.getState().setLastNoteDurationTick(5.4)
    expect(store.getState().viewMode).toBe('stage')
    expect(store.getState().settingsOpen).toBe(true)
    expect(store.getState().gridDivision).toBe('1/24')
    expect(store.getState().isPlaying).toBe(true)
    expect(store.getState().lastNoteDurationTick).toBe(30)

    store.getState().setLastNoteDurationTick(240.6)
    expect(store.getState().lastNoteDurationTick).toBe(241)

    store.getState().setSelectedNoteIds(['n1', 'n2'])
    store.getState().setSelectedTrackId('track-2')
    expect(store.getState().selectedTrackId).toBe('track-2')
    expect(store.getState().selectedNoteIds).toEqual([])

    store.getState().setSelectedHomeProjectPath('/a.json')
    expect(store.getState().selectedHomeProjectPath).toBe('/a.json')
  })

  it('persists zoom, tool mode, and scroll across Stage Mode transitions and selects all notes in active track', () => {
    const store = createProjectStore({
      platform: new MemoryPlatformAdapter(),
      codecs: createDefaultCodecRegistry()
    })

    store.getState().setViewMode('edit')
    store.getState().setPxPerBeat(132)
    store.getState().setPianoRollToolMode('select')
    store.getState().setPianoRollScroll({ left: 320, top: 480 })

    // Switching to Stage Mode and back preserves editor zoom, tool, and scroll position,
    // and requests horizontal alignment to the current Stage playhead position
    expect(store.getState().pendingScrollToPlayhead).toBe(false)
    store.getState().setViewMode('stage')
    expect(store.getState().pendingScrollToPlayhead).toBe(false)
    store.getState().setViewMode('edit')
    expect(store.getState().pendingScrollToPlayhead).toBe(true)
    expect(store.getState().pxPerBeat).toBe(132)
    expect(store.getState().pianoRollToolMode).toBe('select')
    expect(store.getState().pianoRollScroll).toEqual({ left: 320, top: 480 })
    store.getState().consumeScrollToPlayhead()
    expect(store.getState().pendingScrollToPlayhead).toBe(false)

    // selectAllNotes selects every note on the currently selected track
    const activeTrack = store
      .getState()
      .project.tracks.find((t) => t.id === store.getState().selectedTrackId)!
    store.getState().selectAllNotes()
    expect(store.getState().selectedNoteIds).toEqual(activeTrack.notes.map((n) => n.id))
  })

  it('resolves leave prompt promises and cancels superseded prompts safely', async () => {
    const store = createProjectStore({
      platform: new MemoryPlatformAdapter(),
      codecs: createDefaultCodecRegistry()
    })

    // No-op when no prompt is active
    store.getState().resolveLeaveDecision('save')
    expect(store.getState().unsavedPrompt).toBeNull()

    const first = store.getState().requestLeaveDecision({
      message: 'First prompt',
      saveLabel: 'Save',
      discardLabel: 'Discard'
    })
    expect(store.getState().unsavedPrompt?.message).toBe('First prompt')

    // Opening a second prompt cancels the previous pending promise
    const second = store.getState().requestLeaveDecision({
      message: 'Second prompt',
      saveLabel: 'Save',
      discardLabel: 'Discard'
    })
    expect(await first).toBe('cancel')
    expect(store.getState().unsavedPrompt?.message).toBe('Second prompt')

    store.getState().resolveLeaveDecision('discard')
    expect(await second).toBe('discard')
    expect(store.getState().unsavedPrompt).toBeNull()
  })
})

describe('Store Slices: settingsSlice', () => {
  it('reloads theme/sound packs, opens folders, and switches workspace directory', async () => {
    const platform = new MemoryPlatformAdapter(
      [createSampleThemePack('minimal-light', '#fff'), createSampleThemePack('sunset', '#ffeedd')],
      [
        createSampleSoundPack('default-sounds', 'soft-sine'),
        createSampleSoundPack('extra', 'warm-pad')
      ]
    )
    const openFolderSpy = vi.spyOn(platform, 'openFolder')
    const onThemeChanged = vi.fn()
    const store = createProjectStore({
      platform,
      codecs: createDefaultCodecRegistry(),
      onThemeChanged
    })

    await store.getState().initialize()
    store.getState().toggleProjectSoundPack('extra')
    expect(store.getState().mergedSounds.activeSoundPackIds).toEqual(['default-sounds', 'extra'])
    expect(store.getState().mergedSounds.instruments.some((i) => i.id === 'extra:warm-pad')).toBe(
      true
    )
    expect(store.getState().project.soundPacks?.map((p) => p.id)).toEqual([
      'default-sounds',
      'extra'
    ])

    // Switching to a brand-new project resets per-project sound packs independently
    store.getState().newProject()
    expect(store.getState().mergedSounds.activeSoundPackIds).toEqual(['default-sounds'])
    expect(store.getState().mergedSounds.instruments.some((i) => i.id === 'extra:warm-pad')).toBe(
      false
    )

    // Reload packs
    platform.themePacks = [createSampleThemePack('minimal-light', '#eeeeee')]
    await store.getState().reloadThemePacks()
    expect(store.getState().mergedTheme.tokens['--bg-app']).toBe('#eeeeee')
    expect(store.getState().statusMessage).toBe('テーマパックを再読み込みしました')

    await store.getState().reloadSoundPacks()
    expect(store.getState().statusMessage).toBe('音源パックを再読み込みしました')

    const restoreSpy = vi.spyOn(platform, 'restoreSamplePacks')
    await store.getState().restoreSamplePacks('themes')
    expect(restoreSpy).toHaveBeenCalledWith('themes')
    expect(store.getState().statusMessage).toBe('サンプルテーマを再生成しました')
    await store.getState().restoreSamplePacks('sounds')
    expect(restoreSpy).toHaveBeenCalledWith('sounds')
    expect(store.getState().statusMessage).toBe('サンプル音源を再生成しました')

    await store.getState().openFolder('sounds')
    expect(openFolderSpy).toHaveBeenCalledWith('sounds')

    // Choosing a new workspace reloads packs and workspace projects without overwriting the toast
    await store.getState().chooseWorkspaceDir()
    expect(store.getState().settings.workspaceDir).toBe('/memory/CustomWorkspace')
    expect(store.getState().statusMessage).toBe('保存先フォルダを変更しました')

    // Platform errors during pack reloads surface in statusMessage instead of rejecting
    vi.spyOn(platform, 'listSoundPacks').mockRejectedValueOnce(new Error('IO failed'))
    await store.getState().reloadSoundPacks()
    expect(store.getState().statusMessage).toContain('IO failed')

    // Canceled folder dialog leaves settings untouched
    vi.spyOn(platform, 'chooseWorkspaceDir').mockResolvedValueOnce(null)
    await store.getState().chooseWorkspaceDir()
    expect(store.getState().settings.workspaceDir).toBe('/memory/CustomWorkspace')

    store.getState().clearStatusMessage()
    expect(store.getState().statusMessage).toBeNull()
  })

  it('triggers debounced auto-save when switching saveMode from manual to auto on a dirty file', async () => {
    vi.useFakeTimers()
    const platform = new MemoryPlatformAdapter()
    const store = createProjectStore({
      platform,
      codecs: createDefaultCodecRegistry(),
      saveStrategies: createDefaultSaveStrategyRegistry(500)
    })

    await store.getState().initialize()
    await store.getState().updateSettings({ saveMode: 'manual' })
    await store.getState().createWorkspaceProject('empty', { openImmediately: true })
    store.getState().setBpm(145)
    expect(store.getState().isDirty).toBe(true)
    expect(platform.directWriteCount).toBe(0)

    await store.getState().updateSettings({ saveMode: 'auto' })
    await vi.advanceTimersByTimeAsync(550)
    expect(platform.directWriteCount).toBe(1)
    expect(store.getState().isDirty).toBe(false)
  })

  it('auto-toggles required theme packs when switching visualizers and supports reloading visualizer packs', async () => {
    const visualizerPacks: VisualizerPack[] = [
      {
        meta: {
          id: 'base-viz',
          name: 'Base',
          version: '1.0.0',
          author: 'test',
          description: 'No theme deps'
        },
        source: 'builtin',
        path: '/visualizers/base-viz',
        entry: 'index.js',
        context: '2d',
        requiredThemePackIds: []
      },
      {
        meta: {
          id: 'neon-viz',
          name: 'Neon',
          version: '1.0.0',
          author: 'test',
          description: 'Needs neon-theme'
        },
        source: 'user',
        path: '/visualizers/neon-viz',
        entry: 'index.js',
        context: 'canvas',
        requiredThemePackIds: ['neon-theme']
      }
    ]

    const platform = new MemoryPlatformAdapter(
      [
        createSampleThemePack('minimal-light', '#fff'),
        createSampleThemePack('neon-theme', '#050510')
      ],
      [],
      undefined,
      visualizerPacks
    )
    const appliedThemes: string[][] = []
    const store = createProjectStore({
      platform,
      codecs: createDefaultCodecRegistry(),
      onThemeChanged: (merged) => appliedThemes.push(merged.activeThemePackIds)
    })

    await store.getState().initialize()
    expect(store.getState().availableVisualizerPacks.map((p) => p.meta.id)).toEqual([
      'base-viz',
      'neon-viz'
    ])
    expect(store.getState().settings.activeThemePackIds).toEqual(['minimal-light'])

    // Switching to neon-viz automatically enables neon-theme
    await store.getState().updateSettings({ visualizerRendererId: 'neon-viz' })
    expect(store.getState().settings.visualizerRendererId).toBe('neon-viz')
    expect(store.getState().settings.activeThemePackIds).toEqual(['minimal-light', 'neon-theme'])
    expect(appliedThemes[appliedThemes.length - 1]).toEqual(['minimal-light', 'neon-theme'])

    // Manually turning neon-theme off keeps neon-viz active; re-selecting neon-viz restores it
    await store.getState().updateSettings({ activeThemePackIds: ['minimal-light'] })
    expect(store.getState().settings.activeThemePackIds).toEqual(['minimal-light'])
    await store.getState().updateSettings({ visualizerRendererId: 'neon-viz' })
    expect(store.getState().settings.activeThemePackIds).toEqual(['minimal-light', 'neon-theme'])

    // Switching away to base-viz automatically disables neon-theme
    await store.getState().updateSettings({ visualizerRendererId: 'base-viz' })
    expect(store.getState().settings.visualizerRendererId).toBe('base-viz')
    expect(store.getState().settings.activeThemePackIds).toEqual(['minimal-light'])

    // Reloading & restoring sample visualizers increments the reload nonce
    const nonceBefore = store.getState().visualizerReloadNonce
    await store.getState().reloadVisualizerPacks()
    expect(store.getState().visualizerReloadNonce).toBe(nonceBefore + 1)
    await store.getState().restoreSamplePacks('visualizers')
    expect(store.getState().visualizerReloadNonce).toBe(nonceBefore + 2)
  })
})

describe('Store Slices: projectSlice', () => {
  it('clamps BPM/bars, toggles loop/solo, and enforces track removal guards', () => {
    const store = createProjectStore({
      platform: new MemoryPlatformAdapter(),
      codecs: createDefaultCodecRegistry()
    })

    store.getState().setBpm(10)
    expect(store.getState().project.bpm).toBe(40)
    store.getState().setBpm(999.4)
    expect(store.getState().project.bpm).toBe(300)

    store.getState().setBars(0)
    expect(store.getState().project.bars).toBe(1)
    store.getState().setBars(MAX_BARS + 50)
    expect(store.getState().project.bars).toBe(MAX_BARS)

    const initialLoop = store.getState().project.loopEnabled
    store.getState().toggleLoop()
    expect(store.getState().project.loopEnabled).toBe(!initialLoop)

    // Add drum track and test solo toggle
    store.getState().addTrack('drum')
    const drumTrackId = store.getState().selectedTrackId
    const drumTrack = store.getState().project.tracks.find((t) => t.id === drumTrackId)!
    expect(drumTrack.type).toBe('drum')
    expect(drumTrack.instrumentId).toBe('basic-kit')
    store.getState().toggleSolo(drumTrackId)
    expect(store.getState().project.tracks.find((t) => t.id === drumTrackId)?.solo).toBe(true)

    // Removing selected track switches selection to first remaining track
    store.getState().removeTrack(drumTrackId)
    expect(store.getState().selectedTrackId).toBe(store.getState().project.tracks[0].id)

    // Cannot remove the last remaining track
    while (store.getState().project.tracks.length > 1) {
      const last = store.getState().project.tracks[store.getState().project.tracks.length - 1]
      store.getState().removeTrack(last.id)
    }
    expect(store.getState().project.tracks).toHaveLength(1)
    store.getState().removeTrack(store.getState().project.tracks[0].id)
    expect(store.getState().project.tracks).toHaveLength(1)
  })

  it('handles note update/delete, drum pitch clamping, snapshot commits, and undo/redo bounds', () => {
    const store = createProjectStore({
      platform: new MemoryPlatformAdapter(),
      codecs: createDefaultCodecRegistry()
    })

    // Undo/redo at boundary are safe no-ops
    expect(store.getState().canUndo()).toBe(false)
    expect(store.getState().canRedo()).toBe(false)
    store.getState().undo()
    store.getState().redo()

    const synthTrack = store.getState().project.tracks.find((t) => t.type === 'synth')!
    const drumTrack = store.getState().project.tracks.find((t) => t.type === 'drum')!

    // Synth note updates lastNoteDurationTick; drum note does not
    const synthNote = store.getState().addNote(synthTrack.id, {
      pitch: 60,
      startTick: 0,
      durationTick: 360,
      velocity: 0.8
    })
    expect(store.getState().lastNoteDurationTick).toBe(360)

    store.getState().updateNote(synthTrack.id, synthNote.id, { durationTick: 480 })
    expect(store.getState().lastNoteDurationTick).toBe(480)

    const drumNote = store.getState().addNote(drumTrack.id, {
      pitch: 0,
      startTick: 0,
      durationTick: 120,
      velocity: 0.9
    })
    expect(store.getState().lastNoteDurationTick).toBe(480)

    // Move drum note outside lane bounds -> clamps to [0, DRUM_LANES.length - 1]
    store.getState().setSelectedTrackId(drumTrack.id)
    store.getState().setSelectedNoteIds([drumNote.id])
    store.getState().moveSelectedNotes(0, 99)
    const movedDrum = store
      .getState()
      .project.tracks.find((t) => t.id === drumTrack.id)!
      .notes.find((n) => n.id === drumNote.id)!
    expect(movedDrum.pitch).toBe(DRUM_LANES.length - 1)

    // Delete single note removes it from selection too
    store.getState().deleteNote(drumTrack.id, drumNote.id)
    expect(store.getState().selectedNoteIds).toEqual([])

    // Delete selected notes on synth track
    store.getState().setSelectedTrackId(synthTrack.id)
    store.getState().setSelectedNoteIds([synthNote.id])
    store.getState().deleteSelectedNotes()
    expect(
      store
        .getState()
        .project.tracks.find((t) => t.id === synthTrack.id)!
        .notes.some((n) => n.id === synthNote.id)
    ).toBe(false)

    // Empty clipboard paste and empty selection copy/delete are safe no-ops
    store.getState().copySelectedNotes()
    store.getState().pasteNotes(0)
    store.getState().deleteSelectedNotes()

    // commitProjectSnapshot pushes history & marks dirty
    const snap = { ...store.getState().project, title: 'Snapshot Title' }
    store.getState().commitProjectSnapshot(snap)
    expect(store.getState().project.title).toBe('Snapshot Title')
    expect(store.getState().canUndo()).toBe(true)
    store.getState().undo()
    expect(store.getState().project.title).not.toBe('Snapshot Title')
  })

  it('reorders tracks with Undo/Redo support and guards invalid indices', () => {
    const store = createProjectStore({
      platform: new MemoryPlatformAdapter(),
      codecs: createDefaultCodecRegistry()
    })
    const initialIds = store.getState().project.tracks.map((t) => t.id)
    expect(initialIds.length).toBeGreaterThanOrEqual(3)

    // Invalid or no-op moves do not push history
    store.getState().reorderTracks(0, 0)
    store.getState().reorderTracks(-1, 1)
    store.getState().reorderTracks(0, 99)
    expect(store.getState().canUndo()).toBe(false)

    // Move first track to the end
    store.getState().reorderTracks(0, 2)
    expect(store.getState().project.tracks.map((t) => t.id)).toEqual([
      initialIds[1],
      initialIds[2],
      initialIds[0]
    ])
    expect(store.getState().canUndo()).toBe(true)

    // Undo restores previous order
    store.getState().undo()
    expect(store.getState().project.tracks.map((t) => t.id)).toEqual(initialIds)
  })

  it('reconciles selectedTrackId on undo, skips no-op commits, and supports preview track updates', () => {
    const store = createProjectStore({
      platform: new MemoryPlatformAdapter(),
      codecs: createDefaultCodecRegistry()
    })

    const initialTracks = store.getState().project.tracks
    store.getState().addTrack('synth')
    const addedId = store.getState().selectedTrackId
    expect(addedId).not.toBe(initialTracks[0].id)

    // Undoing addTrack must not leave selectedTrackId pointing at the removed track
    store.getState().undo()
    expect(store.getState().project.tracks.some((t) => t.id === addedId)).toBe(false)
    expect(store.getState().selectedTrackId).toBe(initialTracks[0].id)

    // No-op BPM, bars, and track updates must not push redundant undo entries
    const pastLenBefore = store.getState().history.past.length
    store.getState().setBpm(store.getState().project.bpm)
    store.getState().setBars(store.getState().project.bars)
    store.getState().updateTrack(initialTracks[0].id, { name: initialTracks[0].name })
    expect(store.getState().history.past.length).toBe(pastLenBefore)

    // Preview update mutates live project without recording history until commitProjectSnapshot
    store.getState().updateTrack(initialTracks[0].id, { volume: 0.42 }, { recordHistory: false })
    expect(store.getState().project.tracks[0].volume).toBe(0.42)
    expect(store.getState().history.past.length).toBe(pastLenBefore)

    store.getState().commitProjectSnapshot(store.getState().project)
    expect(store.getState().history.past.length).toBe(pastLenBefore + 1)
    store.getState().undo()
    expect(store.getState().project.tracks[0].volume).toBe(initialTracks[0].volume)
  })

  it('creates, switches, renames, and deletes project versions while preserving version roster across Undo/Redo', () => {
    const store = createProjectStore({
      platform: new MemoryPlatformAdapter(),
      codecs: createDefaultCodecRegistry()
    })

    const initialVersionId = store.getState().project.activeVersionId!
    expect(store.getState().project.versions).toHaveLength(1)
    store.getState().setBpm(124)

    // Duplicate into version 2 and edit it independently
    expect(store.getState().createProjectVersion('アレンジ案')).toBe(true)
    const v2Id = store.getState().project.activeVersionId!
    expect(v2Id).not.toBe(initialVersionId)
    expect(store.getState().project.versions).toHaveLength(2)
    expect(store.getState().canUndo()).toBe(false)

    store.getState().setBpm(148)
    expect(store.getState().project.bpm).toBe(148)

    // Active version cannot be deleted
    expect(store.getState().deleteProjectVersion(v2Id)).toBe(false)

    // Renaming inactive version and undoing active edit must NOT revert the rename
    expect(store.getState().renameProjectVersion(initialVersionId, '原案')).toBe(true)
    store.getState().undo()
    expect(store.getState().project.bpm).toBe(124)
    expect(store.getState().project.versions?.find((v) => v.id === initialVersionId)?.name).toBe(
      '原案'
    )

    // Redo restores v2 edit while still keeping v1 renamed
    store.getState().redo()
    expect(store.getState().project.bpm).toBe(148)
    expect(store.getState().project.versions?.find((v) => v.id === initialVersionId)?.name).toBe(
      '原案'
    )

    // Switch back to v1 -> restores v1 BPM and resets Undo stack
    expect(store.getState().switchProjectVersion(initialVersionId)).toBe(true)
    expect(store.getState().project.bpm).toBe(124)
    expect(store.getState().canUndo()).toBe(false)

    // Now v2 is inactive and can be deleted cleanly
    expect(store.getState().deleteProjectVersion(v2Id)).toBe(true)
    expect(store.getState().project.versions).toHaveLength(1)
    expect(store.getState().project.activeVersionId).toBe(initialVersionId)
  })

  it('preserves mergedSounds reference across note and transport edits and recalculates when sound dependencies change', async () => {
    const platform = new MemoryPlatformAdapter(
      [],
      [
        createSampleSoundPack('default-sounds', 'soft-sine'),
        createSampleSoundPack('extra', 'warm-pad')
      ]
    )
    const store = createProjectStore({
      platform,
      codecs: createDefaultCodecRegistry()
    })
    await store.getState().initialize()

    const initialMergedSounds = store.getState().mergedSounds
    const trackId = store.getState().project.tracks[0].id

    // Note edits, BPM changes, volume changes, and Undo/Redo keep mergedSounds stable
    const added = store.getState().addNote(trackId, {
      pitch: 64,
      startTick: 0,
      durationTick: 480,
      velocity: 0.8
    })
    expect(store.getState().mergedSounds).toBe(initialMergedSounds)

    store.getState().setBpm(140)
    expect(store.getState().mergedSounds).toBe(initialMergedSounds)

    store.getState().updateTrack(trackId, { volume: 0.5 })
    expect(store.getState().mergedSounds).toBe(initialMergedSounds)

    store.getState().undo()
    expect(store.getState().mergedSounds).toBe(initialMergedSounds)

    store.getState().deleteNote(trackId, added.id)
    expect(store.getState().mergedSounds).toBe(initialMergedSounds)

    // Toggling a sound pack recalculates mergedSounds
    store.getState().toggleProjectSoundPack('extra')
    const afterPackToggle = store.getState().mergedSounds
    expect(afterPackToggle).not.toBe(initialMergedSounds)
    expect(afterPackToggle.activeSoundPackIds).toContain('extra')

    // Assigning an instrument from an uninstalled pack recalculates missingSoundPacks
    store.getState().updateTrack(trackId, { instrumentId: 'uninstalled-pack:lead' })
    const afterMissingInst = store.getState().mergedSounds
    expect(afterMissingInst).not.toBe(afterPackToggle)
    expect(afterMissingInst.missingSoundPacks.map((p) => p.id)).toContain('uninstalled-pack')

    // Undoing that instrument change restores missingSoundPacks
    store.getState().undo()
    expect(store.getState().mergedSounds.missingSoundPacks).toEqual([])
  })
})

describe('Store Slices: workspaceSlice error handling & fallbacks', () => {
  it('falls back to Save As when direct write fails and handles missing/corrupt project reads', async () => {
    const platform = new MemoryPlatformAdapter()
    const store = createProjectStore({
      platform,
      codecs: createDefaultCodecRegistry()
    })

    await store.getState().initialize()
    await store.getState().createWorkspaceProject('empty', { openImmediately: true })
    const openedPath = store.getState().currentFilePath!

    // Renaming currently open project syncs currentFilePath and project.title
    expect(await store.getState().renameWorkspaceProject(openedPath, 'Renamed Active')).toBe(true)
    expect(store.getState().project.title).toBe('Renamed Active')
    expect(store.getState().currentFilePath).toContain('Renamed Active.json')

    // Failing writeProjectFile falls back to saveProjectAs
    vi.spyOn(platform, 'writeProjectFile').mockRejectedValueOnce(new Error('EACCES'))
    store.getState().setBpm(135)
    expect(await store.getState().saveProject()).toBe(true)
    expect(platform.saveDialogCount).toBe(1)

    // saveProjectQuietly handles error cleanly and resets isAutoSaving
    vi.spyOn(platform, 'writeProjectFile').mockRejectedValueOnce(new Error('Disk full'))
    expect(await store.getState().saveProjectQuietly()).toBe(false)
    expect(store.getState().isAutoSaving).toBe(false)
    expect(store.getState().statusMessage).toContain('自動保存失敗')

    // Deleting currently open project clears currentFilePath
    const currentPath = store.getState().currentFilePath!
    expect(await store.getState().deleteWorkspaceProject(currentPath)).toBe(true)
    expect(store.getState().currentFilePath).toBeNull()
    expect(await store.getState().saveProjectQuietly()).toBe(false)

    // Opening nonexistent or corrupt project returns false with status message
    expect(await store.getState().openWorkspaceProject('/missing.json')).toBe(false)
    expect(store.getState().statusMessage).toBe('プロジェクトを開けませんでした')

    vi.spyOn(platform, 'openProjectFile').mockResolvedValueOnce({
      canceled: false,
      filePath: '/broken.json',
      content: '{not-valid-json'
    })
    expect(await store.getState().openProject()).toBe(false)
    expect(store.getState().statusMessage).toContain('読み込み失敗')
  })

  it('handles platform errors gracefully on initialize and workspace mutations', async () => {
    const platform = new MemoryPlatformAdapter()
    vi.spyOn(platform, 'loadSettings').mockRejectedValueOnce(new Error('Settings unreadable'))
    const store = createProjectStore({
      platform,
      codecs: createDefaultCodecRegistry()
    })

    await store.getState().initialize()
    expect(store.getState().statusMessage).toContain('初期化エラー')

    vi.spyOn(platform, 'createWorkspaceProject').mockRejectedValueOnce(new Error('Create failed'))
    expect(await store.getState().createWorkspaceProject('empty')).toBeNull()
    expect(store.getState().statusMessage).toContain('作成失敗')

    vi.spyOn(platform, 'duplicateWorkspaceProject').mockRejectedValueOnce(new Error('Dup failed'))
    expect(await store.getState().duplicateWorkspaceProject('/x.json')).toBeNull()
    expect(store.getState().statusMessage).toContain('複製失敗')

    vi.spyOn(platform, 'deleteWorkspaceProject').mockRejectedValueOnce(new Error('Del failed'))
    expect(await store.getState().deleteWorkspaceProject('/x.json')).toBe(false)
    expect(store.getState().statusMessage).toContain('削除失敗')

    vi.spyOn(platform, 'saveProjectFile').mockRejectedValueOnce(new Error('Save dialog IPC failed'))
    expect(await store.getState().saveProjectAs()).toBe(false)
    expect(store.getState().statusMessage).toContain('Save dialog IPC failed')

    vi.spyOn(platform, 'openProjectFile').mockRejectedValueOnce(new Error('Open dialog IPC failed'))
    expect(await store.getState().openProject()).toBe(false)
    expect(store.getState().statusMessage).toContain('Open dialog IPC failed')
  })

  it('keeps isDirty true when edits occur during an in-flight save and syncs history on rename', async () => {
    const platform = new MemoryPlatformAdapter()
    const store = createProjectStore({
      platform,
      codecs: createDefaultCodecRegistry()
    })

    const created = await store.getState().createWorkspaceProject('empty', {
      openImmediately: true
    })
    expect(created).not.toBeNull()
    const originalPath = created!.filePath

    // Rename active project, then edit + undo should keep the renamed title
    expect(await store.getState().renameWorkspaceProject(originalPath, 'Renamed Song')).toBe(true)
    expect(store.getState().project.title).toBe('Renamed Song')
    store.getState().setBpm(140)
    store.getState().undo()
    expect(store.getState().project.title).toBe('Renamed Song')
    expect(store.getState().project.bpm).toBe(120)

    // Trigger quiet save and mutate project while writeProjectFile is still pending
    const deferredWrite = { finish: () => {} }
    const origWrite = platform.writeProjectFile.bind(platform)
    vi.spyOn(platform, 'writeProjectFile').mockImplementationOnce(
      (filePath, content) =>
        new Promise((resolve) => {
          deferredWrite.finish = () => {
            void origWrite(filePath, content).then(resolve)
          }
        })
    )

    store.getState().setBpm(128)
    expect(store.getState().isDirty).toBe(true)
    const savePromise = store.getState().saveProjectQuietly()
    // Newer edit arrives before save finishes
    store.getState().setBpm(132)
    deferredWrite.finish()
    await savePromise

    expect(store.getState().isAutoSaving).toBe(false)
    expect(store.getState().isDirty).toBe(true)
  })

  it('builds consistent loaded project state and formats unknown error values', () => {
    const empty = {
      title: 'Empty',
      bpm: 120,
      bars: 4,
      loopEnabled: true,
      tracks: []
    }
    const loadedEmpty = buildLoadedProjectState(empty, null)
    expect(loadedEmpty.project).toMatchObject(empty)
    expect(loadedEmpty.project.activeVersionId).toBe('version-1')
    expect(loadedEmpty.project.versions).toHaveLength(1)
    expect(loadedEmpty.history.present).toBe(loadedEmpty.project)
    expect(loadedEmpty.history.past).toEqual([])
    expect(loadedEmpty.selectedTrackId).toBe('')
    expect(loadedEmpty.selectedNoteIds).toEqual([])
    expect(loadedEmpty.clipboardNotes).toEqual([])
    expect(loadedEmpty.clipboardTrackType).toBeNull()
    expect(loadedEmpty.pianoRollScroll).toEqual({ left: 0, top: null })
    expect(loadedEmpty.pendingScrollToPlayhead).toBe(false)
    expect(loadedEmpty.currentFilePath).toBeNull()
    expect(loadedEmpty.isDirty).toBe(false)
    expect(loadedEmpty.viewMode).toBe('edit')
    expect(loadedEmpty.versionsModalOpen).toBe(false)
    expect(loadedEmpty.createVersionModalOpen).toBe(false)
    expect(loadedEmpty.hintsModalOpen).toBe(false)

    const withTrack = {
      ...empty,
      tracks: [
        {
          id: 'track-1',
          name: 'Synth',
          type: 'synth' as const,
          instrumentId: 'soft-sine',
          colorIndex: 0,
          volume: 0.8,
          muted: false,
          solo: false,
          notes: []
        }
      ]
    }
    const loadedWithTrack = buildLoadedProjectState(withTrack, '/songs/demo.json')
    expect(loadedWithTrack.selectedTrackId).toBe('track-1')
    expect(loadedWithTrack.currentFilePath).toBe('/songs/demo.json')

    expect(formatError(new Error('Disk full'))).toBe('Disk full')
    expect(formatError('plain string error')).toBe('plain string error')
  })

  it('blocks pasting notes across incompatible pitch domains and allows pasting within the same domain', () => {
    const store = createProjectStore({
      platform: new MemoryPlatformAdapter(),
      codecs: createDefaultCodecRegistry()
    })

    const synthTrack = store.getState().project.tracks.find((t) => t.type === 'synth')!
    const drumTrack = store.getState().project.tracks.find((t) => t.type === 'drum')!
    const origSynthCount = synthTrack.notes.length
    const origDrumCount = drumTrack.notes.length

    // Copy from drum track -> paste into synth track is blocked
    store.getState().setSelectedTrackId(drumTrack.id)
    store.getState().setSelectedNoteIds([drumTrack.notes[0].id])
    store.getState().copySelectedNotes()
    expect(store.getState().clipboardTrackType).toBe('drum')

    store.getState().setSelectedTrackId(synthTrack.id)
    expect(store.getState().pasteNotes(0)).toBeNull()
    expect(store.getState().statusMessage).toBe(
      '異なる種類のノーツはこのトラックにペーストできません'
    )
    expect(store.getState().project.tracks.find((t) => t.id === synthTrack.id)!.notes).toHaveLength(
      origSynthCount
    )

    // Copy from synth track -> paste into drum track is blocked
    store.getState().setSelectedNoteIds([synthTrack.notes[0].id])
    store.getState().copySelectedNotes()
    expect(store.getState().clipboardTrackType).toBe('synth')

    store.getState().setSelectedTrackId(drumTrack.id)
    expect(store.getState().pasteNotes(0)).toBeNull()
    expect(store.getState().statusMessage).toBe(
      '異なる種類のノーツはこのトラックにペーストできません'
    )
    expect(store.getState().project.tracks.find((t) => t.id === drumTrack.id)!.notes).toHaveLength(
      origDrumCount
    )

    // Paste into another synth track (same melodic pitch domain) succeeds
    store.getState().addTrack('synth')
    const secondSynthId = store.getState().selectedTrackId
    expect(store.getState().pasteNotes(480)).not.toBeNull()
    const secondSynth = store.getState().project.tracks.find((t) => t.id === secondSynthId)!
    expect(secondSynth.notes).toHaveLength(1)
    expect(secondSynth.notes[0].pitch).toBe(synthTrack.notes[0].pitch)
    expect(secondSynth.notes[0].startTick).toBe(480)
  })

  it('tracks update state events, banner dismissal, and guards unsaved changes before auto-update restart', async () => {
    const platform = new MemoryPlatformAdapter()
    platform.updateState = {
      currentVersion: '0.2.0',
      mode: 'auto',
      platform: 'win32',
      arch: 'x64',
      status: 'idle'
    }
    const store = createProjectStore({
      platform,
      codecs: createDefaultCodecRegistry()
    })

    const unsubscribe = await store.getState().initUpdater()
    expect(store.getState().updateState.currentVersion).toBe('0.2.0')
    expect(store.getState().updateState.mode).toBe('auto')

    // Push event from Main updates state and re-shows banner on a newer version
    store.getState().dismissUpdateBanner()
    expect(store.getState().updateBannerDismissed).toBe(true)

    platform.emitUpdateState({
      ...platform.updateState,
      status: 'downloaded',
      latestVersion: '0.3.0',
      progress: { percent: 100, transferredBytes: 1000, totalBytes: 1000 }
    })
    expect(store.getState().updateState.status).toBe('downloaded')
    expect(store.getState().updateBannerDismissed).toBe(false)

    // Settings modal tab targeting
    store.getState().setSettingsOpen(true, 'update')
    expect(store.getState().settingsOpen).toBe(true)
    expect(store.getState().settingsInitialTab).toBe('update')
    store.getState().setSettingsOpen(false)
    expect(store.getState().settingsInitialTab).toBeNull()

    // In manual save mode with unsaved edits, canceling the prompt aborts auto-update restart
    await store.getState().updateSettings({ saveMode: 'manual' })
    store.getState().setViewMode('edit')
    store.getState().setTitle('Unsaved Song')
    expect(store.getState().isDirty).toBe(true)

    const canceled = await store.getState().applyUpdate(async () => 'cancel')
    expect(canceled).toBe(false)
    expect(platform.applyUpdateCount).toBe(0)

    const proceeded = await store.getState().applyUpdate(async () => 'discard')
    expect(proceeded).toBe(true)
    expect(platform.applyUpdateCount).toBe(1)

    // Assisted mode opens installer and shows guidance toast without blocking
    platform.emitUpdateState({
      currentVersion: '0.2.0',
      mode: 'assisted',
      platform: 'darwin',
      arch: 'arm64',
      status: 'downloaded',
      latestVersion: '0.3.0',
      downloadedFilePath: '/Downloads/Onkai-0.3.0-mac-arm64.dmg'
    })
    const openedDmg = await store.getState().applyUpdate(async () => 'cancel')
    expect(openedDmg).toBe(true)
    expect(platform.applyUpdateCount).toBe(2)
    expect(store.getState().statusMessage).toContain('.dmg')

    unsubscribe()
  })
})
