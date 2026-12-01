import { useEffect, useRef, useState } from 'react'
import { clamp } from '@core/musicMath'
import { isImeComposing } from '../shortcuts'

export interface NumericInputProps {
  value: number
  min: number
  max: number
  onCommit: (nextValue: number) => void
  className?: string
  testId?: string
  ariaLabel?: string
}

/**
 * Reusable bounded integer input that lets users type freely without mid-keystroke
 * clamping, committing on Enter/blur, reverting on Escape, and stepping on Up/Down.
 */
export function NumericInput({
  value,
  min,
  max,
  onCommit,
  className,
  testId,
  ariaLabel
}: NumericInputProps) {
  const [text, setText] = useState(String(value))
  const skipBlurCommitRef = useRef(false)

  useEffect(() => {
    setText(String(value))
  }, [value])

  const commit = (): void => {
    const trimmed = text.trim()
    const parsed = Number(trimmed)
    if (trimmed.length === 0 || !Number.isFinite(parsed)) {
      setText(String(value))
      return
    }
    const next = clamp(Math.round(parsed), min, max)
    if (next !== value) {
      onCommit(next)
    }
    setText(String(next))
  }

  return (
    <input
      type="text"
      inputMode="numeric"
      value={text}
      aria-label={ariaLabel}
      onFocus={() => {
        skipBlurCommitRef.current = false
      }}
      onChange={(e) => {
        skipBlurCommitRef.current = false
        setText(e.target.value)
      }}
      onBlur={() => {
        if (skipBlurCommitRef.current) {
          skipBlurCommitRef.current = false
          return
        }
        commit()
      }}
      onKeyDown={(e) => {
        if (isImeComposing(e)) return
        if (e.key === 'Enter') {
          skipBlurCommitRef.current = true
          commit()
          e.currentTarget.blur()
        } else if (e.key === 'Escape') {
          e.stopPropagation()
          skipBlurCommitRef.current = true
          setText(String(value))
          e.currentTarget.blur()
        } else if (e.key === 'ArrowUp') {
          e.preventDefault()
          const next = clamp(value + 1, min, max)
          if (next !== value) onCommit(next)
        } else if (e.key === 'ArrowDown') {
          e.preventDefault()
          const next = clamp(value - 1, min, max)
          if (next !== value) onCommit(next)
        }
      }}
      className={className}
      data-testid={testId}
    />
  )
}
