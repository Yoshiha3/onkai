// @vitest-environment jsdom
import { readFileSync } from 'fs'
import { join } from 'path'
import { beforeEach, describe, expect, it } from 'vitest'
import type { MergedThemeConfig, MergedThemeTextures } from '@core/types'
import { EMPTY_MERGED_TEXTURES, FALLBACK_VISUALIZER_PRESET } from '@packs/packMerger'
import {
  applyPackTheme,
  buildThemeTexturesCss,
  DEFAULT_WINDOW_BG_COLOR,
  isDarkHexColor,
  normalizeHexColor,
  resolveWindowAppearance
} from '@packs/themeApplier'

function makeConfig(
  tokens: Record<string, string>,
  overrideCss = '',
  textures: MergedThemeTextures = EMPTY_MERGED_TEXTURES
): MergedThemeConfig {
  return {
    activeThemePackIds: ['test-theme'],
    tokens,
    overrideCss,
    visualizer: FALLBACK_VISUALIZER_PRESET,
    textures
  }
}

describe('applyPackTheme', () => {
  beforeEach(() => {
    document.documentElement.removeAttribute('style')
    delete document.documentElement.dataset.themeReady
    document.head.innerHTML = ''
  })

  it('applies CSS custom properties starting with -- and ignores non-custom keys', () => {
    applyPackTheme(
      makeConfig(
        {
          '--bg-app': '#121316',
          '--accent': '#4f8cff',
          invalidKey: 'red'
        },
        '.custom { opacity: 0.9; }'
      )
    )

    expect(document.documentElement.style.getPropertyValue('--bg-app')).toBe('#121316')
    expect(document.documentElement.style.getPropertyValue('--accent')).toBe('#4f8cff')
    expect(document.documentElement.style.getPropertyValue('invalidKey')).toBe('')

    const styleEl = document.getElementById('onkai-pack-override-css')
    expect(styleEl).not.toBeNull()
    expect(styleEl?.textContent).toBe('.custom { opacity: 0.9; }')
  })

  it('removes stale tokens from previous theme and reuses the single override style element', () => {
    applyPackTheme(
      makeConfig({ '--bg-app': '#111111', '--old-only': '#abcdef' }, '.v1 { color: red; }')
    )
    expect(document.documentElement.style.getPropertyValue('--old-only')).toBe('#abcdef')

    applyPackTheme(makeConfig({ '--bg-app': '#ffffff', '--new-only': '#123456' }, '.v2 {}'))

    expect(document.documentElement.style.getPropertyValue('--bg-app')).toBe('#ffffff')
    expect(document.documentElement.style.getPropertyValue('--new-only')).toBe('#123456')
    expect(document.documentElement.style.getPropertyValue('--old-only')).toBe('')

    const styleEls = document.querySelectorAll('#onkai-pack-override-css')
    expect(styleEls).toHaveLength(1)
    expect(styleEls[0].textContent).toBe('.v2 {}')
    expect(document.documentElement.style.colorScheme).toBe('light')
    expect(document.documentElement.dataset.themeReady).toBe('true')
  })

  it('normalizes colors and resolves dark/light window appearance from --bg-app', () => {
    expect(normalizeHexColor('#16191F')).toBe('#16191f')
    expect(normalizeHexColor('#abc')).toBe('#aabbcc')
    expect(normalizeHexColor('#16191fcc')).toBe('#16191f')
    expect(normalizeHexColor('rgb(22, 25, 31)')).toBe('#16191f')
    expect(normalizeHexColor('invalid')).toBeNull()

    expect(isDarkHexColor('#16191f')).toBe(true)
    expect(isDarkHexColor('#f6f7f9')).toBe(false)

    expect(resolveWindowAppearance({ '--bg-app': '#16191f' })).toEqual({
      backgroundColor: '#16191f',
      colorScheme: 'dark'
    })
    expect(resolveWindowAppearance({})).toEqual({
      backgroundColor: DEFAULT_WINDOW_BG_COLOR,
      colorScheme: 'light'
    })

    applyPackTheme(makeConfig({ '--bg-app': '#16191f' }))
    expect(document.documentElement.style.colorScheme).toBe('dark')
    expect(document.documentElement.dataset.themeReady).toBe('true')
  })

  it('generates and injects 9-slice / tile texture CSS and pixelated flag', () => {
    const textures: MergedThemeTextures = {
      pixelated: true,
      slots: {
        'ui-button': {
          url: 'onkai-theme://assets/packs/pixel-8bit/textures/ui-button.png',
          packId: 'pixel-8bit',
          relativePath: 'textures/ui-button.png',
          slice: [3, 3, 3, 3],
          tint: false
        },
        'ui-bg-tile': {
          url: 'onkai-theme://assets/packs/pixel-8bit/textures/ui-bg-tile.png',
          packId: 'pixel-8bit',
          relativePath: 'textures/ui-bg-tile.png',
          slice: [3, 3, 3, 3],
          tint: false
        }
      }
    }

    const css = buildThemeTexturesCss(textures)
    expect(css).toContain(
      'border-image-source: url("onkai-theme://assets/packs/pixel-8bit/textures/ui-button.png")'
    )
    expect(css).toContain('border-image-slice: 3 3 3 3 fill')
    expect(css).toContain('image-rendering: pixelated')
    expect(css).toContain('[data-ui-part="bg"]')

    applyPackTheme(makeConfig({ '--bg-app': '#0f121c' }, '', textures))
    expect(document.documentElement.dataset.pixelated).toBe('true')
    const texStyle = document.getElementById('onkai-pack-textures-css')
    expect(texStyle?.textContent).toContain('ui-button.png')

    applyPackTheme(makeConfig({ '--bg-app': '#ffffff' }, '', EMPTY_MERGED_TEXTURES))
    expect(document.documentElement.dataset.pixelated).toBeUndefined()
    expect(document.getElementById('onkai-pack-textures-css')?.textContent).toBe('')
  })

  it('does not let pixel-8bit override CSS force white text onto unstyled buttons', () => {
    const overrideCss = readFileSync(
      join(process.cwd(), 'resources/themes/pixel-8bit/override.css'),
      'utf-8'
    )
    applyPackTheme(makeConfig({ '--bg-app': '#4a4e57', '--text-primary': '#f5f7fa' }, overrideCss))

    const styledBtn = document.createElement('button')
    styledBtn.dataset.uiActive = 'true'
    const unstyledBtn = document.createElement('button')
    unstyledBtn.dataset.uiUnstyled = 'true'
    unstyledBtn.dataset.uiActive = 'true'
    document.body.append(styledBtn, unstyledBtn)

    try {
      expect(getComputedStyle(styledBtn).color).toBe('rgb(255, 255, 255)')
      expect(getComputedStyle(unstyledBtn).color).not.toBe('rgb(255, 255, 255)')
    } finally {
      styledBtn.remove()
      unstyledBtn.remove()
    }
  })
})
