// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { versionPreview } from '@renderer/audioContext'
import { VersionListModal } from '@renderer/components/VersionListModal'
import { projectStore } from '@renderer/store/useProjectStore'

describe('VersionListModal', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.useFakeTimers()
    projectStore.getState().setVersionsModalOpen(false)
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => {
      projectStore.getState().setVersionsModalOpen(false)
      root.unmount()
    })
    container.remove()
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('does not subscribe to versionPreview or render content while closed, and stops preview on close', () => {
    const subscribeSpy = vi.spyOn(versionPreview, 'subscribe')
    const stopSpy = vi.spyOn(versionPreview, 'stop').mockImplementation(() => {})

    act(() => {
      root.render(createElement(VersionListModal))
    })

    expect(container.querySelector('[data-testid="version-list-modal"]')).toBeNull()
    expect(subscribeSpy).not.toHaveBeenCalled()

    // Mutating project while modal is closed must not mount content or subscribe
    act(() => {
      projectStore.getState().setBpm(132)
    })
    expect(subscribeSpy).not.toHaveBeenCalled()

    // Opening mounts content and subscribes; closing stops preview cleanly
    act(() => {
      projectStore.getState().setVersionsModalOpen(true)
    })
    expect(container.querySelector('[data-testid="version-list-modal"]')).not.toBeNull()
    expect(subscribeSpy).toHaveBeenCalledTimes(1)

    act(() => {
      projectStore.getState().setVersionsModalOpen(false)
    })
    expect(container.querySelector('[data-testid="version-list-modal"]')).toBeNull()
    expect(stopSpy).toHaveBeenCalled()
  })

  it('throttles preview seek slider updates while playing instead of updating on every 60fps frame', () => {
    let listener: ((id: string | null) => void) | null = null
    vi.spyOn(versionPreview, 'subscribe').mockImplementation((cb) => {
      listener = cb
      return () => {
        listener = null
      }
    })
    vi.spyOn(versionPreview, 'getPlayingVersionId').mockReturnValue(null)
    vi.spyOn(versionPreview, 'stop').mockImplementation(() => {})

    let tickValue = 0
    const getTickSpy = vi.spyOn(versionPreview, 'getCurrentTick').mockImplementation(() => {
      tickValue += 20
      return tickValue
    })

    act(() => {
      projectStore.getState().setVersionsModalOpen(true)
      root.render(createElement(VersionListModal))
    })

    const activeVersionId = projectStore.getState().project.activeVersionId!
    act(() => {
      listener?.(activeVersionId)
    })

    // Advance 500ms (~30 animation frames at 60fps); throttled to ~15fps => <= 10 syncs
    act(() => {
      vi.advanceTimersByTime(500)
    })
    expect(getTickSpy.mock.calls.length).toBeGreaterThanOrEqual(5)
    expect(getTickSpy.mock.calls.length).toBeLessThanOrEqual(10)
  })
})
