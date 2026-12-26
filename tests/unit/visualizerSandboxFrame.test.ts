// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createEmptyProject } from '@core/demoProject'
import type { VisualizerPack } from '@core/types'
import { FALLBACK_VISUALIZER_PRESET } from '@packs/packMerger'
import {
  VisualizerSandboxFrame,
  type VisualizerFrameSnapshot,
  type VisualizerSandboxError
} from '@renderer/components/VisualizerSandboxFrame'
import type { VisualizerThemeColors } from '@visualizers/types'

const TEST_PACK: VisualizerPack = {
  meta: {
    id: 'test-vis',
    name: 'Test Vis',
    version: '1.0.0',
    author: 'test',
    description: 'Test'
  },
  source: 'user',
  path: '/visualizers/test-vis',
  entry: 'index.js',
  context: '2d',
  requiredThemePackIds: []
}

const TEST_THEME: VisualizerThemeColors = {
  surface: '#ffffff',
  surfaceAlt: '#f1f3f7',
  border: '#e2e6ed',
  textPrimary: '#1e2430',
  textSecondary: '#5c6678',
  textMuted: '#8c96a8',
  accent: '#3b6ea5',
  fontUi: 'sans-serif',
  fontMono: 'monospace'
}

const EMPTY_SNAPSHOT: VisualizerFrameSnapshot = {
  currentTick: 0,
  isPlaying: false,
  waveform: new Uint8Array(new ArrayBuffer(8)),
  frequency: new Uint8Array(new ArrayBuffer(8)),
  ripples: []
}

describe('VisualizerSandboxFrame', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.useFakeTimers()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => {
      root.unmount()
    })
    container.remove()
    vi.useRealTimers()
  })

  function mountFrame(onErrorChange: (error: VisualizerSandboxError | null) => void) {
    act(() => {
      root.render(
        createElement(VisualizerSandboxFrame, {
          pack: TEST_PACK,
          reloadNonce: 0,
          project: createEmptyProject(),
          preset: FALLBACK_VISUALIZER_PRESET,
          trackColors: ['#3b6ea5'],
          theme: TEST_THEME,
          getFrameSnapshot: () => EMPTY_SNAPSHOT,
          onErrorChange
        })
      )
    })
    const iframe = container.querySelector('iframe')
    expect(iframe).not.toBeNull()
    return iframe as HTMLIFrameElement
  }

  function dispatchFromIframe(iframe: HTMLIFrameElement, data: unknown) {
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          source: iframe.contentWindow,
          data
        })
      )
    })
  }

  it('does not overwrite a load error with the timeout error after 5 seconds', () => {
    const onErrorChange = vi.fn<(error: VisualizerSandboxError | null) => void>()
    const iframe = mountFrame(onErrorChange)

    dispatchFromIframe(iframe, {
      type: 'error',
      packId: TEST_PACK.meta.id,
      phase: 'load',
      message: 'SyntaxError: unexpected token'
    })
    expect(onErrorChange).toHaveBeenLastCalledWith({
      phase: 'load',
      message: 'SyntaxError: unexpected token'
    })

    act(() => {
      vi.advanceTimersByTime(6000)
    })
    expect(onErrorChange).toHaveBeenLastCalledWith({
      phase: 'load',
      message: 'SyntaxError: unexpected token'
    })
  })

  it('does not overwrite a render error with the timeout error after becoming ready', () => {
    const onErrorChange = vi.fn<(error: VisualizerSandboxError | null) => void>()
    const iframe = mountFrame(onErrorChange)

    dispatchFromIframe(iframe, { type: 'ready', packId: TEST_PACK.meta.id })
    expect(iframe.getAttribute('data-visualizer-ready')).toBe('true')

    dispatchFromIframe(iframe, {
      type: 'error',
      packId: TEST_PACK.meta.id,
      phase: 'render',
      message: 'ReferenceError: foo is not defined'
    })
    expect(iframe.getAttribute('data-visualizer-ready')).toBe('false')
    expect(onErrorChange).toHaveBeenLastCalledWith({
      phase: 'render',
      message: 'ReferenceError: foo is not defined'
    })

    act(() => {
      vi.advanceTimersByTime(6000)
    })
    expect(onErrorChange).toHaveBeenLastCalledWith({
      phase: 'render',
      message: 'ReferenceError: foo is not defined'
    })
  })

  it('reports a load timeout when the sandbox never signals ready', () => {
    const onErrorChange = vi.fn<(error: VisualizerSandboxError | null) => void>()
    mountFrame(onErrorChange)

    act(() => {
      vi.advanceTimersByTime(5000)
    })
    expect(onErrorChange).toHaveBeenLastCalledWith({
      phase: 'load',
      message: 'ビジュアライザの読み込みがタイムアウトしました'
    })
  })

  it('sends only one initial frame when mounted idle and redraws on demand for redrawNonce changes', () => {
    const getFrameSnapshot = vi.fn(() => EMPTY_SNAPSHOT)
    const project = createEmptyProject()
    const renderWith = (props: { isPlaying: boolean; redrawNonce: number }) => {
      act(() => {
        root.render(
          createElement(VisualizerSandboxFrame, {
            pack: TEST_PACK,
            reloadNonce: 0,
            project,
            preset: FALLBACK_VISUALIZER_PRESET,
            trackColors: ['#3b6ea5'],
            theme: TEST_THEME,
            isPlaying: props.isPlaying,
            redrawNonce: props.redrawNonce,
            getFrameSnapshot
          })
        )
      })
    }

    renderWith({ isPlaying: false, redrawNonce: 0 })
    const iframe = container.querySelector('iframe') as HTMLIFrameElement
    dispatchFromIframe(iframe, { type: 'ready', packId: TEST_PACK.meta.id })

    expect(getFrameSnapshot).toHaveBeenCalledTimes(1)

    // Advancing time while idle does not keep pumping frames
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    expect(getFrameSnapshot).toHaveBeenCalledTimes(1)

    // Seeking while paused bumps redrawNonce and schedules a single redraw
    renderWith({ isPlaying: false, redrawNonce: 1 })
    act(() => {
      vi.advanceTimersByTime(100)
    })
    expect(getFrameSnapshot).toHaveBeenCalledTimes(2)
  })

  it('pumps continuously while playing and stops after the settle window once paused', () => {
    const getFrameSnapshot = vi.fn(() => EMPTY_SNAPSHOT)
    const project = createEmptyProject()
    const renderWith = (isPlaying: boolean) => {
      act(() => {
        root.render(
          createElement(VisualizerSandboxFrame, {
            pack: TEST_PACK,
            reloadNonce: 0,
            project,
            preset: FALLBACK_VISUALIZER_PRESET,
            trackColors: ['#3b6ea5'],
            theme: TEST_THEME,
            isPlaying,
            getFrameSnapshot
          })
        )
      })
    }

    renderWith(true)
    const iframe = container.querySelector('iframe') as HTMLIFrameElement
    dispatchFromIframe(iframe, { type: 'ready', packId: TEST_PACK.meta.id })

    act(() => {
      vi.advanceTimersByTime(120)
    })
    const callsWhilePlaying = getFrameSnapshot.mock.calls.length
    expect(callsWhilePlaying).toBeGreaterThan(2)

    // Pausing keeps pumping through the settle window so decay animations finish
    renderWith(false)
    act(() => {
      vi.advanceTimersByTime(2500)
    })
    const callsAfterSettle = getFrameSnapshot.mock.calls.length
    expect(callsAfterSettle).toBeGreaterThan(callsWhilePlaying)

    // Once settled, no further frames are pumped while idle
    act(() => {
      vi.advanceTimersByTime(2000)
    })
    expect(getFrameSnapshot.mock.calls.length).toBe(callsAfterSettle)
  })
})
