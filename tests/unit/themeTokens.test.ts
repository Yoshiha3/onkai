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
    expect(tokens.barShade).toBe('transparent')
    expect(tokens.keyLabelLight).toBe('#d9e6ff')
    expect(tokens.keyLabelDark).toBe('#242b42')
    expect(tokens.keyLabelActive).toBe('#0f121c')
  })

  it('parses custom piano roll tokens and clamps numeric values', () => {
    const style = document.documentElement.style
    style.setProperty('--pr-note-radius', '0')
    style.setProperty('--pr-bar-shade', 'rgba(8, 10, 20, 0.24)')
    style.setProperty('--pr-key-label-light', '#ffffff')
    style.setProperty('--pr-key-label-dark', '#111111')
    style.setProperty('--pr-key-label-active', '#000000')
    style.setProperty('--font-mono', '"SF Mono", monospace')

    const tokens = readThemeTokens()
    expect(tokens.noteRadius).toBe(0)
    expect(tokens.barShade).toBe('rgba(8, 10, 20, 0.24)')
    expect(tokens.keyLabelLight).toBe('#ffffff')
    expect(tokens.keyLabelDark).toBe('#111111')
    expect(tokens.keyLabelActive).toBe('#000000')
    expect(tokens.fontMono).toBe('"SF Mono", monospace')

    style.setProperty('--pr-note-radius', '99px')
    expect(readThemeTokens().noteRadius).toBe(12)

    style.setProperty('--pr-note-radius', '-5')
    expect(readThemeTokens().noteRadius).toBe(0)
  })

  it('falls back safely when numeric piano roll tokens contain invalid values', () => {
    document.documentElement.style.setProperty('--pr-note-radius', 'not-a-number')
    expect(readThemeTokens().noteRadius).toBe(4)
  })
})
