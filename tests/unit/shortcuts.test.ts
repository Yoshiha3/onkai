import { describe, expect, it, vi } from 'vitest'
import { createDefaultCodecRegistry } from '@codecs/CodecRegistry'
import { MemoryPlatformAdapter } from '@platform/MemoryPlatformAdapter'
import {
  dispatchKeyboardShortcut,
  formatShortcut,
  isImeComposing,
  isMacPlatform,
  type ShortcutKeyEvent
} from '@renderer/shortcuts'
import { createProjectStore } from '@renderer/store/useProjectStore'

function keyEvent(partial: Partial<ShortcutKeyEvent>): ShortcutKeyEvent {
  return {
    key: '',
    code: '',
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    isTextInput: false,
    ...partial
  }
}

function createHarness() {
  const store = createProjectStore({
    platform: new MemoryPlatformAdapter(),
    codecs: createDefaultCodecRegistry()
  })
  const actions = {
    togglePlayPause: vi.fn(),
    requestNewProject: vi.fn(async () => true),
    getCurrentTick: vi.fn(() => 960.4),
    seek: vi.fn(),
    previewNote: vi.fn()
  }
  return { store, actions }
}

describe('dispatchKeyboardShortcut', () => {
  it('handles Escape across overlays and Stage Mode with proper priority even inside text inputs', () => {
    const { store, actions } = createHarness()
    const resolveSpy = vi.spyOn(store.getState(), 'resolveLeaveDecision')
    const setSettingsSpy = vi.spyOn(store.getState(), 'setSettingsOpen')
    const setViewSpy = vi.spyOn(store.getState(), 'setViewMode')

    // 1. Unsaved prompt has highest priority
    store.setState({
      viewMode: 'stage',
      settingsOpen: true,
      unsavedPrompt: {
        message: 'Unsaved',
        saveLabel: 'Save',
        discardLabel: 'Discard',
        resolve: vi.fn()
      }
    })
    const res1 = dispatchKeyboardShortcut(keyEvent({ key: 'Escape', isTextInput: true }), {
      state: store.getState(),
      actions
    })
    expect(res1).toEqual({
      matched: true,
      preventDefault: false,
      id: 'escape-overlay-or-stage'
    })
    expect(resolveSpy).toHaveBeenCalledWith('cancel')
    expect(setSettingsSpy).not.toHaveBeenCalled()

    // 2. Version and hints modals close before settings and stage
    store.setState({
      unsavedPrompt: null,
      createVersionModalOpen: true,
      versionsModalOpen: true,
      hintsModalOpen: true,
      settingsOpen: true
    })
    dispatchKeyboardShortcut(keyEvent({ key: 'Escape' }), { state: store.getState(), actions })
    expect(store.getState().createVersionModalOpen).toBe(false)
    expect(store.getState().versionsModalOpen).toBe(true)

    dispatchKeyboardShortcut(keyEvent({ key: 'Escape' }), { state: store.getState(), actions })
    expect(store.getState().versionsModalOpen).toBe(false)
    expect(store.getState().hintsModalOpen).toBe(true)

    dispatchKeyboardShortcut(keyEvent({ key: 'Escape' }), { state: store.getState(), actions })
    expect(store.getState().hintsModalOpen).toBe(false)
    expect(setSettingsSpy).not.toHaveBeenCalled()

    // 3. Settings modal closes next
    dispatchKeyboardShortcut(keyEvent({ key: 'Escape' }), { state: store.getState(), actions })
    expect(setSettingsSpy).toHaveBeenCalledWith(false)

    // 4. Stage mode exits to edit
    store.setState({ settingsOpen: false, viewMode: 'stage' })
    dispatchKeyboardShortcut(keyEvent({ key: 'Escape' }), { state: store.getState(), actions })
    expect(setViewSpy).toHaveBeenCalledWith('edit')
  })

  it('clears selected notes on Escape in edit mode without interfering with text inputs or empty selection', () => {
    const { store, actions } = createHarness()
    store.setState({ viewMode: 'edit', selectedNoteIds: [] })

    // No selection -> Escape does not match
    expect(
      dispatchKeyboardShortcut(keyEvent({ key: 'Escape' }), { state: store.getState(), actions })
        .matched
    ).toBe(false)

    // With selection in text input -> Escape is left to the input (e.g. cancel track rename)
    store.setState({ selectedNoteIds: ['n1', 'n2'] })
    expect(
      dispatchKeyboardShortcut(keyEvent({ key: 'Escape', isTextInput: true }), {
        state: store.getState(),
        actions
      }).matched
    ).toBe(false)
    expect(store.getState().selectedNoteIds).toEqual(['n1', 'n2'])

    // With selection in edit mode -> Escape clears selection
    const res = dispatchKeyboardShortcut(keyEvent({ key: 'Escape' }), {
      state: store.getState(),
      actions
    })
    expect(res).toEqual({ matched: true, preventDefault: true, id: 'clear-note-selection' })
    expect(store.getState().selectedNoteIds).toEqual([])
  })

  it('suppresses non-Escape shortcuts while typing in inputs or when overlays are open', () => {
    const { store, actions } = createHarness()
    store.setState({ viewMode: 'edit' })

    expect(
      dispatchKeyboardShortcut(keyEvent({ code: 'Space', key: ' ', isTextInput: true }), {
        state: store.getState(),
        actions
      }).matched
    ).toBe(false)

    store.setState({ settingsOpen: true })
    expect(
      dispatchKeyboardShortcut(keyEvent({ code: 'Space', key: ' ' }), {
        state: store.getState(),
        actions
      }).matched
    ).toBe(false)
    expect(actions.togglePlayPause).not.toHaveBeenCalled()
  })

  it('routes Home screen shortcuts (Cmd+N, Enter) and ignores edit-only bindings', () => {
    const { store, actions } = createHarness()
    store.setState({ viewMode: 'home', selectedHomeProjectPath: null })

    const openSpy = vi.spyOn(store.getState(), 'openWorkspaceProject').mockResolvedValue(true)

    // Enter without selection does not match
    expect(
      dispatchKeyboardShortcut(keyEvent({ key: 'Enter' }), { state: store.getState(), actions })
        .matched
    ).toBe(false)

    // Enter with selected project opens it
    store.setState({ selectedHomeProjectPath: '/memory/song.json' })
    const enterRes = dispatchKeyboardShortcut(keyEvent({ key: 'Enter' }), {
      state: store.getState(),
      actions
    })
    expect(enterRes).toEqual({ matched: true, preventDefault: true, id: 'home-open-selected' })
    expect(openSpy).toHaveBeenCalledWith('/memory/song.json')

    // Cmd+N requests new project on Home
    const newRes = dispatchKeyboardShortcut(keyEvent({ key: 'n', metaKey: true }), {
      state: store.getState(),
      actions
    })
    expect(newRes.id).toBe('new-project')
    expect(actions.requestNewProject).toHaveBeenCalledTimes(1)

    // Space does not toggle playback on Home
    expect(
      dispatchKeyboardShortcut(keyEvent({ code: 'Space', key: ' ' }), {
        state: store.getState(),
        actions
      }).matched
    ).toBe(false)
  })

  it('routes Edit and Stage mode shortcuts (Space, Undo/Redo, Copy/Paste, Save/SaveAs, Delete)', () => {
    const { store, actions } = createHarness()
    store.setState({ viewMode: 'edit' })

    const undoSpy = vi.spyOn(store.getState(), 'undo')
    const redoSpy = vi.spyOn(store.getState(), 'redo')
    const copySpy = vi.spyOn(store.getState(), 'copySelectedNotes')
    const pasteSpy = vi.spyOn(store.getState(), 'pasteNotes')
    const saveSpy = vi.spyOn(store.getState(), 'saveProject').mockResolvedValue(true)
    const saveAsSpy = vi.spyOn(store.getState(), 'saveProjectAs').mockResolvedValue(true)
    const delSpy = vi.spyOn(store.getState(), 'deleteSelectedNotes')

    dispatchKeyboardShortcut(keyEvent({ code: 'Space', key: ' ' }), {
      state: store.getState(),
      actions
    })
    dispatchKeyboardShortcut(keyEvent({ key: 'z', ctrlKey: true }), {
      state: store.getState(),
      actions
    })
    dispatchKeyboardShortcut(keyEvent({ key: 'Z', ctrlKey: true, shiftKey: true }), {
      state: store.getState(),
      actions
    })
    dispatchKeyboardShortcut(keyEvent({ key: 'c', metaKey: true }), {
      state: store.getState(),
      actions
    })
    dispatchKeyboardShortcut(keyEvent({ key: 'v', metaKey: true }), {
      state: store.getState(),
      actions
    })
    dispatchKeyboardShortcut(keyEvent({ key: 's', metaKey: true }), {
      state: store.getState(),
      actions
    })
    dispatchKeyboardShortcut(keyEvent({ key: 'S', metaKey: true, shiftKey: true }), {
      state: store.getState(),
      actions
    })
    dispatchKeyboardShortcut(keyEvent({ key: 'Backspace' }), {
      state: store.getState(),
      actions
    })

    expect(actions.togglePlayPause).toHaveBeenCalledTimes(1)
    expect(undoSpy).toHaveBeenCalledTimes(1)
    expect(redoSpy).toHaveBeenCalledTimes(1)
    expect(copySpy).toHaveBeenCalledTimes(1)
    expect(pasteSpy).toHaveBeenCalledWith(960)
    expect(saveSpy).toHaveBeenCalledTimes(1)
    expect(saveAsSpy).toHaveBeenCalledTimes(1)
    expect(delSpy).toHaveBeenCalledTimes(1)

    // Stage mode allows Space, blocks Edit-only undo
    store.setState({ viewMode: 'stage' })
    dispatchKeyboardShortcut(keyEvent({ code: 'Space', key: ' ' }), {
      state: store.getState(),
      actions
    })
    dispatchKeyboardShortcut(keyEvent({ key: 'z', metaKey: true }), {
      state: store.getState(),
      actions
    })
    expect(actions.togglePlayPause).toHaveBeenCalledTimes(2)
    expect(undoSpy).toHaveBeenCalledTimes(1)
  })

  it('handles select-all (Cmd+A) and semitone/octave transpose shortcuts with preview sound', () => {
    const { store, actions } = createHarness()
    store.setState({ viewMode: 'edit' })

    const synthTrack = store.getState().project.tracks.find((t) => t.type === 'synth')!
    const firstNoteOrigPitch = synthTrack.notes[0].pitch

    // ArrowUp without selection is ignored
    expect(
      dispatchKeyboardShortcut(keyEvent({ key: 'ArrowUp' }), {
        state: store.getState(),
        actions
      }).matched
    ).toBe(false)

    // Cmd+A selects all notes in active track
    const selectAllRes = dispatchKeyboardShortcut(keyEvent({ key: 'a', metaKey: true }), {
      state: store.getState(),
      actions
    })
    expect(selectAllRes.id).toBe('select-all-notes')
    expect(store.getState().selectedNoteIds).toHaveLength(synthTrack.notes.length)

    // ArrowUp shifts selected notes +1 semitone and previews anchor note
    const upRes = dispatchKeyboardShortcut(keyEvent({ key: 'ArrowUp' }), {
      state: store.getState(),
      actions
    })
    expect(upRes.id).toBe('transpose-up-semitone')
    expect(store.getState().project.tracks[0].notes[0].pitch).toBe(firstNoteOrigPitch + 1)
    expect(actions.previewNote).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: synthTrack.id }),
      firstNoteOrigPitch + 1,
      0.14
    )

    // Shift+ArrowDown shifts selected notes -12 semitones
    const octDownRes = dispatchKeyboardShortcut(keyEvent({ key: 'ArrowDown', shiftKey: true }), {
      state: store.getState(),
      actions
    })
    expect(octDownRes.id).toBe('transpose-down-octave')
    expect(store.getState().project.tracks[0].notes[0].pitch).toBe(firstNoteOrigPitch - 11)
    expect(actions.previewNote).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: synthTrack.id }),
      firstNoteOrigPitch - 11,
      0.14
    )

    // Shift+ArrowUp is disabled on drum tracks (drums have no octaves)
    const drumTrack = store.getState().project.tracks.find((t) => t.type === 'drum')!
    store.getState().setSelectedTrackId(drumTrack.id)
    store.getState().selectAllNotes()
    expect(
      dispatchKeyboardShortcut(keyEvent({ key: 'ArrowUp', shiftKey: true }), {
        state: store.getState(),
        actions
      }).matched
    ).toBe(false)
  })

  it('advances playhead to pasted end tick on Cmd+V and does not seek when clipboard is empty', () => {
    const { store, actions } = createHarness()
    store.setState({ viewMode: 'edit' })

    // Empty clipboard -> paste does not move playhead
    dispatchKeyboardShortcut(keyEvent({ key: 'v', metaKey: true }), {
      state: store.getState(),
      actions
    })
    expect(actions.seek).not.toHaveBeenCalled()

    // Copy the first note (duration 360 ticks) and paste at current tick (960) -> seeks to 1320
    const firstNote = store.getState().project.tracks[0].notes[0]
    store.getState().setSelectedNoteIds([firstNote.id])
    store.getState().copySelectedNotes()

    dispatchKeyboardShortcut(keyEvent({ key: 'v', metaKey: true }), {
      state: store.getState(),
      actions
    })
    expect(actions.seek).toHaveBeenCalledWith(960 + firstNote.durationTick)
  })
})

describe('formatShortcut', () => {
  it('formats modifier and special keys from SHORTCUT_BINDINGS for macOS and non-macOS', () => {
    expect(formatShortcut('save-project', { isMac: true })).toBe('Cmd+S')
    expect(formatShortcut('save-project', { isMac: false })).toBe('Ctrl+S')
    expect(formatShortcut('save-project-as', { isMac: true })).toBe('Cmd+Shift+S')
    expect(formatShortcut('save-project-as', { isMac: false })).toBe('Ctrl+Shift+S')
    expect(formatShortcut('toggle-play-pause', { isMac: false })).toBe('Space')
    expect(formatShortcut('transpose-up-semitone', { isMac: false })).toBe('↑')
    expect(formatShortcut('transpose-down-octave', { isMac: false })).toBe('Shift+↓')
    expect(formatShortcut('escape-overlay-or-stage', { isMac: true })).toBe('Esc')
    expect(formatShortcut('clear-note-selection', { isMac: true })).toBe('Esc')
  })

  it('detects macOS platform strings accurately', () => {
    expect(isMacPlatform('MacIntel')).toBe(true)
    expect(isMacPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X)')).toBe(true)
    expect(isMacPlatform('Win32')).toBe(false)
    expect(isMacPlatform('Linux x86_64')).toBe(false)
  })
})

describe('isImeComposing', () => {
  it('detects active IME composition across DOM and React synthetic keyboard events', () => {
    expect(isImeComposing({ key: 'Enter', isComposing: true })).toBe(true)
    expect(isImeComposing({ key: 'Enter', nativeEvent: { isComposing: true } })).toBe(true)
    expect(isImeComposing({ key: 'Enter', keyCode: 229 })).toBe(true)
    expect(isImeComposing({ key: 'Enter', nativeEvent: { keyCode: 229 } })).toBe(true)
    expect(isImeComposing({ key: 'Process', isComposing: false })).toBe(true)
    expect(isImeComposing({ key: 'Enter', isComposing: false, keyCode: 13 })).toBe(false)
  })
})
