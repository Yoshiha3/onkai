// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { readThemeTokens } from '@renderer/themeTokens'

describe('readThemeTokens', () => {
  beforeEach(() => {
    document.documentElement.removeAttribute('style')
  })

  it('returns default piano roll style tokens when no custom properties are set', () => {
    const tokens = readThemeTokens()
    expect(tokens.noteRadius).toBe(4)
    expect(tokens.noteBevel).toBe('none')
    expect(tokens.keyStyle).toBe('flat')
    expect(tokens.gridDither).toBe('none')
    expect(tokens.barShade).toBe('transparent')
    expect(tokens.playheadCap).toBe('circle')
  })

  it('parses custom pixel piano roll tokens and clamps numeric values', () => {
    const style = document.documentElement.style
    style.setProperty('--pr-note-radius', '0')
    style.setProperty('--pr-note-bevel', 'pixel')
    style.setProperty('--pr-key-style', 'pixel')
    style.setProperty('--pr-grid-dither', 'checker')
    style.setProperty('--pr-bar-shade', 'rgba(8, 10, 20, 0.24)')
    style.setProperty('--pr-playhead-cap', 'pixel')
    style.setProperty('--font-mono', '"SF Mono", monospace')

    const tokens = readThemeTokens()
    expect(tokens.noteRadius).toBe(0)
    expect(tokens.noteBevel).toBe('pixel')
    expect(tokens.keyStyle).toBe('pixel')
    expect(tokens.gridDither).toBe('checker')
    expect(tokens.barShade).toBe('rgba(8, 10, 20, 0.24)')
    expect(tokens.playheadCap).toBe('pixel')
    expect(tokens.fontMono).toBe('"SF Mono", monospace')

    style.setProperty('--pr-note-radius', '99px')
    expect(readThemeTokens().noteRadius).toBe(12)

    style.setProperty('--pr-note-radius', '-5')
    expect(readThemeTokens().noteRadius).toBe(0)
  })

  it('falls back safely when piano roll tokens contain invalid values', () => {
    const style = document.documentElement.style
    style.setProperty('--pr-note-radius', 'not-a-number')
    style.setProperty('--pr-note-bevel', 'unknown')
    style.setProperty('--pr-key-style', 'unknown')
    style.setProperty('--pr-grid-dither', 'unknown')
    style.setProperty('--pr-playhead-cap', 'unknown')

    const tokens = readThemeTokens()
    expect(tokens.noteRadius).toBe(4)
    expect(tokens.noteBevel).toBe('none')
    expect(tokens.keyStyle).toBe('flat')
    expect(tokens.gridDither).toBe('none')
    expect(tokens.playheadCap).toBe('circle')
  })
})
