// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NumericInput } from '@renderer/components/NumericInput'

function setNativeInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  setter?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

describe('NumericInput', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => {
      root.unmount()
    })
    container.remove()
  })

  it('reverts without committing on Escape and commits only once on Enter', () => {
    const onCommit = vi.fn()
    act(() => {
      root.render(
        createElement(NumericInput, {
          value: 120,
          min: 40,
          max: 300,
          onCommit,
          testId: 'num'
        })
      )
    })

    const input = container.querySelector('input') as HTMLInputElement
    act(() => {
      input.focus()
      setNativeInputValue(input, '180')
    })
    expect(input.value).toBe('180')

    // Escape must revert and not commit even though blur fires synchronously
    act(() => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(onCommit).not.toHaveBeenCalled()
    expect(input.value).toBe('120')

    // Enter must commit exactly once even when blur follows synchronously
    act(() => {
      input.focus()
      setNativeInputValue(input, '145')
    })
    act(() => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    expect(onCommit).toHaveBeenCalledTimes(1)
    expect(onCommit).toHaveBeenCalledWith(145)
  })

  it('skips arrow stepping commits when already at min or max bounds', () => {
    const onCommit = vi.fn()
    act(() => {
      root.render(
        createElement(NumericInput, {
          value: 40,
          min: 40,
          max: 300,
          onCommit
        })
      )
    })

    const input = container.querySelector('input') as HTMLInputElement
    act(() => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    })
    expect(onCommit).not.toHaveBeenCalled()

    act(() => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }))
    })
    expect(onCommit).toHaveBeenCalledTimes(1)
    expect(onCommit).toHaveBeenCalledWith(41)
  })
})
