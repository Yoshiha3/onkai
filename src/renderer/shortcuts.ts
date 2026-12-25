import { getTrackTypeSpec } from '@core/trackTypes'
import type { Track } from '@core/types'
import type { ProjectStoreState, ViewMode } from './store/types'

export interface ShortcutKeyEvent {
  key: string
  code: string
  metaKey: boolean
  ctrlKey: boolean
  shiftKey: boolean
  isTextInput: boolean
}

export interface ComposingKeyEventLike {
  readonly isComposing?: boolean
  readonly nativeEvent?: { readonly isComposing?: boolean; readonly keyCode?: number }
  readonly keyCode?: number
  readonly key?: string
}

/**
 * Detects whether a keyboard event is part of an active IME composition
 * (e.g. confirming Japanese kana-kanji conversion with Enter or canceling with Escape).
 */
export function isImeComposing(event: ComposingKeyEventLike): boolean {
  return (
    event.isComposing === true ||
    event.nativeEvent?.isComposing === true ||
    event.keyCode === 229 ||
    event.nativeEvent?.keyCode === 229 ||
    event.key === 'Process'
  )
}

export function isTextInputTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return (
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT' ||
    target.isContentEditable
  )
}

export interface ShortcutActions {
  togglePlayPause: () => void
  requestNewProject: () => Promise<boolean>
  getCurrentTick: () => number
  seek?: (tick: number) => void
  previewNote?: (track: Track, pitch: number, durationSeconds?: number) => void
}

export interface ShortcutContext {
  state: ProjectStoreState
  actions: ShortcutActions
}

export interface ShortcutBinding {
  readonly id: string
  readonly description: string
  readonly views: readonly ViewMode[] | 'any'
  readonly keys?: readonly string[]
  readonly code?: string
  readonly mod?: boolean
  readonly shift?: boolean
  readonly allowInOverlay?: boolean
  readonly preventDefault?: boolean
  readonly when?: (ctx: ShortcutContext) => boolean
  readonly run: (ctx: ShortcutContext) => unknown
}

function transposeSelectedNotes(ctx: ShortcutContext, deltaPitch: number): void {
  const { state, actions } = ctx
  const track = state.project.tracks.find((t) => t.id === state.selectedTrackId)
  if (!track) return
  const movedAnchor = state.moveSelectedNotes(0, deltaPitch)
  if (movedAnchor) {
    actions.previewNote?.(track, movedAnchor.pitch, 0.14)
  }
}

function isSelectedTrackMelodic(state: ProjectStoreState): boolean {
  const track = state.project.tracks.find((t) => t.id === state.selectedTrackId)
  return Boolean(track && getTrackTypeSpec(track.type).pitchDomain === 'melodic')
}

function hasOpenOverlay(state: ProjectStoreState): boolean {
  return Boolean(
    state.unsavedPrompt ||
      state.settingsOpen ||
      state.createVersionModalOpen ||
      state.versionsModalOpen ||
      state.hintsModalOpen
  )
}

/**
 * Declarative global keyboard shortcut table.
 * Adding, remapping, or displaying shortcuts only requires editing this table.
 */
export const SHORTCUT_BINDINGS = [
  {
    id: 'escape-overlay-or-stage',
    description: 'モーダルを閉じる / Stage Mode を終了',
    views: 'any',
    keys: ['escape'],
    allowInOverlay: true,
    preventDefault: false,
    when: ({ state }) => hasOpenOverlay(state) || state.viewMode === 'stage',
    run: ({ state }) => {
      if (state.unsavedPrompt) state.resolveLeaveDecision('cancel')
      else if (state.createVersionModalOpen) state.setCreateVersionModalOpen(false)
      else if (state.versionsModalOpen) state.setVersionsModalOpen(false)
      else if (state.hintsModalOpen) state.setHintsModalOpen(false)
      else if (state.settingsOpen) state.setSettingsOpen(false)
      else if (state.viewMode === 'stage') state.setViewMode('edit')
    }
  },
  {
    id: 'clear-note-selection',
    description: 'ノーツの選択を解除',
    views: ['edit'],
    keys: ['escape'],
    when: ({ state }) => state.selectedNoteIds.length > 0,
    run: ({ state }) => state.setSelectedNoteIds([])
  },
  {
    id: 'new-project',
    description: '新規プロジェクトを作成',
    views: ['home', 'edit'],
    keys: ['n'],
    mod: true,
    run: ({ actions }) => actions.requestNewProject()
  },
  {
    id: 'home-open-selected',
    description: '選択中のプロジェクトを開く',
    views: ['home'],
    keys: ['enter'],
    when: ({ state }) => Boolean(state.selectedHomeProjectPath),
    run: ({ state }) => {
      if (state.selectedHomeProjectPath) {
        return state.openWorkspaceProject(state.selectedHomeProjectPath)
      }
    }
  },
  {
    id: 'toggle-play-pause',
    description: '再生 / 一時停止',
    views: ['edit', 'stage'],
    code: 'Space',
    run: ({ actions }) => actions.togglePlayPause()
  },
  {
    id: 'redo',
    description: 'やり直し',
    views: ['edit'],
    keys: ['z'],
    mod: true,
    shift: true,
    run: ({ state }) => state.redo()
  },
  {
    id: 'undo',
    description: '元に戻す',
    views: ['edit'],
    keys: ['z'],
    mod: true,
    shift: false,
    run: ({ state }) => state.undo()
  },
  {
    id: 'copy-notes',
    description: '選択中のノーツをコピー',
    views: ['edit'],
    keys: ['c'],
    mod: true,
    run: ({ state }) => state.copySelectedNotes()
  },
  {
    id: 'paste-notes',
    description: '現在位置にノーツをペースト',
    views: ['edit'],
    keys: ['v'],
    mod: true,
    run: ({ state, actions }) => {
      const endTick = state.pasteNotes(Math.round(actions.getCurrentTick()))
      if (endTick !== null) {
        actions.seek?.(endTick)
      }
    }
  },
  {
    id: 'save-project-as',
    description: '別名で保存',
    views: ['edit'],
    keys: ['s'],
    mod: true,
    shift: true,
    run: ({ state }) => state.saveProjectAs()
  },
  {
    id: 'save-project',
    description: '上書き保存',
    views: ['edit'],
    keys: ['s'],
    mod: true,
    shift: false,
    run: ({ state }) => state.saveProject()
  },
  {
    id: 'select-all-notes',
    description: '現在のトラックの全ノーツを選択',
    views: ['edit'],
    keys: ['a'],
    mod: true,
    run: ({ state }) => state.selectAllNotes()
  },
  {
    id: 'transpose-up-octave',
    description: '選択中のノーツを1オクターブ上げる',
    views: ['edit'],
    keys: ['arrowup'],
    mod: false,
    shift: true,
    when: ({ state }) => state.selectedNoteIds.length > 0 && isSelectedTrackMelodic(state),
    run: (ctx) => transposeSelectedNotes(ctx, 12)
  },
  {
    id: 'transpose-down-octave',
    description: '選択中のノーツを1オクターブ下げる',
    views: ['edit'],
    keys: ['arrowdown'],
    mod: false,
    shift: true,
    when: ({ state }) => state.selectedNoteIds.length > 0 && isSelectedTrackMelodic(state),
    run: (ctx) => transposeSelectedNotes(ctx, -12)
  },
  {
    id: 'transpose-up-semitone',
    description: '選択中のノーツを半音上げる',
    views: ['edit'],
    keys: ['arrowup'],
    mod: false,
    shift: false,
    when: ({ state }) => state.selectedNoteIds.length > 0,
    run: (ctx) => transposeSelectedNotes(ctx, 1)
  },
  {
    id: 'transpose-down-semitone',
    description: '選択中のノーツを半音下げる',
    views: ['edit'],
    keys: ['arrowdown'],
    mod: false,
    shift: false,
    when: ({ state }) => state.selectedNoteIds.length > 0,
    run: (ctx) => transposeSelectedNotes(ctx, -1)
  },
  {
    id: 'delete-selected-notes',
    description: '選択中のノーツを削除',
    views: ['edit'],
    keys: ['delete', 'backspace'],
    run: ({ state }) => state.deleteSelectedNotes()
  }
] as const satisfies readonly ShortcutBinding[]

export type ShortcutId = (typeof SHORTCUT_BINDINGS)[number]['id']

const KEY_LABELS: Readonly<Record<string, string>> = {
  arrowup: '↑',
  arrowdown: '↓',
  escape: 'Esc',
  enter: 'Enter',
  delete: 'Delete',
  backspace: 'Backspace'
}

export function isMacPlatform(platform?: string): boolean {
  const value =
    platform ??
    (typeof navigator !== 'undefined' ? `${navigator.platform} ${navigator.userAgent}` : '')
  return /mac/i.test(value)
}

function formatKeyToken(binding: ShortcutBinding): string {
  if (binding.code === 'Space') return 'Space'
  const raw = binding.keys?.[0]
  if (!raw) return ''
  return KEY_LABELS[raw.toLowerCase()] ?? raw.toUpperCase()
}

export function formatShortcutBinding(
  binding: ShortcutBinding,
  options?: { isMac?: boolean }
): string {
  const isMac = options?.isMac ?? isMacPlatform()
  const parts: string[] = []
  if (binding.mod) parts.push(isMac ? 'Cmd' : 'Ctrl')
  if (binding.shift) parts.push('Shift')
  const keyLabel = formatKeyToken(binding)
  if (keyLabel) parts.push(keyLabel)
  return parts.join('+')
}

export function formatShortcut(
  id: ShortcutId,
  options?: { isMac?: boolean },
  bindings: readonly ShortcutBinding[] = SHORTCUT_BINDINGS
): string {
  const found = bindings.find((b) => b.id === id)
  return found ? formatShortcutBinding(found, options) : ''
}

function matchesBinding(
  binding: ShortcutBinding,
  event: ShortcutKeyEvent,
  ctx: ShortcutContext
): boolean {
  const overlayOrInput = event.isTextInput || hasOpenOverlay(ctx.state)
  if (overlayOrInput && !binding.allowInOverlay) return false

  if (binding.views !== 'any' && !binding.views.includes(ctx.state.viewMode)) {
    return false
  }

  const mod = event.metaKey || event.ctrlKey
  if (binding.mod !== undefined && binding.mod !== mod) return false
  if (binding.shift !== undefined && binding.shift !== event.shiftKey) return false

  if (binding.code !== undefined && event.code !== binding.code) return false
  if (binding.keys !== undefined && !binding.keys.includes(event.key.toLowerCase())) {
    return false
  }
  if (binding.when && !binding.when(ctx)) return false

  return true
}

/**
 * Finds the first matching shortcut binding, runs it, and reports whether
 * the browser event should call `preventDefault()`.
 */
export function dispatchKeyboardShortcut(
  event: ShortcutKeyEvent,
  ctx: ShortcutContext,
  bindings: readonly ShortcutBinding[] = SHORTCUT_BINDINGS
): { matched: boolean; preventDefault: boolean; id?: string } {
  for (const binding of bindings) {
    if (!matchesBinding(binding, event, ctx)) continue
    void binding.run(ctx)
    return {
      matched: true,
      preventDefault: binding.preventDefault !== false,
      id: binding.id
    }
  }
  return { matched: false, preventDefault: false }
}
