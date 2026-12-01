import { describe, expect, it } from 'vitest'
import type { Project, SoundPack, ThemePack, VisualizerPack } from '@core/types'
import {
  applyVisualizerThemeDependencies,
  getSoundPackCategory,
  mergeSoundPacks,
  mergeThemePacks,
  resolveProjectSounds,
  resolveVisualizerPack,
  resolveVisualizerThemeIssues
} from '@packs/packMerger'

const lightTheme: ThemePack = {
  meta: {
    id: 'minimal-light',
    name: 'Minimal Light',
    version: '1.0.0',
    author: 'Test',
    description: 'Light theme'
  },
  source: 'builtin',
  path: '/themes/minimal-light',
  tokens: {
    '--bg-app': '#ffffff',
    '--accent-primary': '#336699'
  },
  overrideCss: '.a { color: red; }',
  visualizer: { background: '#ffffff', waveColor: '#336699' }
}

const darkTheme: ThemePack = {
  meta: {
    id: 'minimal-dark',
    name: 'Minimal Dark',
    version: '1.0.0',
    author: 'Test',
    description: 'Dark theme'
  },
  source: 'builtin',
  path: '/themes/minimal-dark',
  tokens: {
    '--bg-app': '#111111'
  },
  overrideCss: '.b { color: blue; }',
  visualizer: { background: '#111111' }
}

const defaultSounds: SoundPack = {
  meta: {
    id: 'default-sounds',
    name: 'Default Electronic Kit',
    version: '1.0.0',
    author: 'Test',
    description: 'Built-in sounds'
  },
  source: 'builtin',
  path: '/sounds/default-sounds',
  instruments: [
    {
      id: 'soft-sine',
      name: 'Soft Sine',
      type: 'synth',
      synth: { waveform: 'sine', attack: 0.01, decay: 0.1, sustain: 0.5, release: 0.2 }
    },
    { id: 'basic-kit', name: 'Basic Rhythm Kit', type: 'drum' }
  ]
}

const extraSounds: SoundPack = {
  meta: {
    id: 'chiptune',
    name: 'Chiptune Pack',
    version: '1.0.0',
    author: 'User',
    description: 'Extra chiptune sounds'
  },
  source: 'user',
  path: '/sounds/chiptune',
  instruments: [
    {
      id: 'soft-sine',
      name: 'Retro Sine',
      type: 'synth',
      synth: { waveform: 'triangle', attack: 0.005, decay: 0.1, sustain: 0.6, release: 0.1 }
    },
    {
      id: 'extra-bell',
      name: 'Extra Bell',
      type: 'synth',
      synth: { waveform: 'square', attack: 0.005, decay: 0.2, sustain: 0.2, release: 0.3 }
    }
  ]
}

describe('mergeThemePacks & mergeSoundPacks', () => {
  it('always pins minimal-light as the lowest theme layer and applies overlays in priority order', () => {
    // Even if activeThemePackIds omits minimal-light, it is pinned at index 0
    const merged = mergeThemePacks([lightTheme, darkTheme], ['minimal-dark'])
    expect(merged.activeThemePackIds).toEqual(['minimal-light', 'minimal-dark'])
    expect(merged.tokens['--bg-app']).toBe('#111111')
    expect(merged.tokens['--accent-primary']).toBe('#336699')
    expect(merged.visualizer.background).toBe('#111111')
    expect(merged.visualizer.waveColor).toBe('#336699')
    expect(merged.overrideCss).toContain('.a { color: red; }')
    expect(merged.overrideCss).toContain('.b { color: blue; }')

    const fallback = mergeThemePacks([lightTheme, darkTheme], [])
    expect(fallback.activeThemePackIds).toEqual(['minimal-light'])
  })

  it('pins default-sounds and appends user sound packs without overriding or colliding', () => {
    // Even if activeSoundPackIds omits default-sounds, it is pinned at index 0
    // User pack instruments are namespaced so identical raw IDs never override default-sounds
    const merged = mergeSoundPacks([defaultSounds, extraSounds], ['chiptune'])
    expect(merged.activeSoundPackIds).toEqual(['default-sounds', 'chiptune'])
    expect(merged.instruments.map((i) => i.id)).toEqual([
      'soft-sine',
      'basic-kit',
      'chiptune:soft-sine',
      'chiptune:extra-bell'
    ])
    expect(merged.instruments.find((i) => i.id === 'soft-sine')?.name).toBe('Soft Sine')
    expect(merged.instruments.find((i) => i.id === 'chiptune:soft-sine')?.name).toBe('Retro Sine')
    expect(merged.instruments.find((i) => i.id === 'chiptune:soft-sine')?.packName).toBe(
      'Chiptune Pack'
    )

    expect(getSoundPackCategory(defaultSounds)).toBe('both')
    expect(getSoundPackCategory(extraSounds)).toBe('synth')

    const emptyRequest = mergeSoundPacks([defaultSounds, extraSounds], [])
    expect(emptyRequest.activeSoundPackIds).toEqual(['default-sounds'])
    expect(emptyRequest.instruments.map((i) => i.id)).toEqual(['soft-sine', 'basic-kit'])
  })

  it('resolves per-project sound packs and reports missing packs without mutating project tracks', () => {
    const project: Project = {
      title: 'Missing Pack Test',
      bpm: 120,
      bars: 4,
      loopEnabled: true,
      soundPacks: [
        { id: 'default-sounds', name: 'Default Electronic Kit' },
        { id: 'chiptune', name: 'Chiptune Pack' },
        { id: 'missing-lofi', name: 'Lo-Fi Keys', version: '1.0.0' }
      ],
      tracks: [
        {
          id: 't1',
          name: 'Lead',
          type: 'synth',
          instrumentId: 'chiptune:extra-bell',
          colorIndex: 0,
          volume: 0.8,
          muted: false,
          solo: false,
          notes: []
        },
        {
          id: 't2',
          name: 'Ghost',
          type: 'synth',
          instrumentId: 'unlisted-pack:pad',
          colorIndex: 1,
          volume: 0.8,
          muted: false,
          solo: false,
          notes: []
        }
      ]
    }

    const resolved = resolveProjectSounds(project, [defaultSounds, extraSounds])
    expect(resolved.activeSoundPackIds).toEqual(['default-sounds', 'chiptune'])
    expect(resolved.instruments.some((i) => i.id === 'chiptune:extra-bell')).toBe(true)
    expect(resolved.missingSoundPacks).toEqual([
      { id: 'missing-lofi', name: 'Lo-Fi Keys', version: '1.0.0' },
      { id: 'unlisted-pack' }
    ])
  })

  it('auto-enables and disables visualizer theme dependencies and detects missing or disabled themes', () => {
    const neonTheme: ThemePack = {
      meta: {
        id: 'neon-stage',
        name: 'Neon Stage',
        version: '1.0.0',
        author: 'Test',
        description: 'Visualizer companion theme'
      },
      source: 'user',
      path: '/themes/neon-stage',
      tokens: {},
      overrideCss: ''
    }
    const available = [lightTheme, darkTheme, neonTheme]

    // Enabling a visualizer with a required theme turns that theme on while keeping other themes
    const enabled = applyVisualizerThemeDependencies(
      ['minimal-light', 'minimal-dark'],
      available,
      [],
      ['neon-stage']
    )
    expect(enabled).toEqual(['minimal-light', 'minimal-dark', 'neon-stage'])

    // Switching away turns the previous visualizer's required theme off
    const disabled = applyVisualizerThemeDependencies(enabled, available, ['neon-stage'], [])
    expect(disabled).toEqual(['minimal-light', 'minimal-dark'])

    // Re-selecting the visualizer restores a manually disabled dependency theme
    const restored = applyVisualizerThemeDependencies(
      ['minimal-light'],
      available,
      ['neon-stage'],
      ['neon-stage']
    )
    expect(restored).toEqual(['minimal-light', 'neon-stage'])

    // Never disables the pinned base theme even if listed
    const baseSafe = applyVisualizerThemeDependencies(
      ['minimal-light', 'minimal-dark'],
      available,
      ['minimal-light'],
      []
    )
    expect(baseSafe).toEqual(['minimal-light', 'minimal-dark'])

    // Reports both missing (uninstalled) and manually disabled required themes
    const issues = resolveVisualizerThemeIssues(['neon-stage', 'uninstalled-theme'], available, [
      'minimal-light'
    ])
    expect(issues).toEqual([
      { packId: 'neon-stage', packName: 'Neon Stage', reason: 'disabled' },
      { packId: 'uninstalled-theme', reason: 'missing' }
    ])

    // No issues once required theme is active
    expect(
      resolveVisualizerThemeIssues(['neon-stage'], available, ['minimal-light', 'neon-stage'])
    ).toEqual([])
  })

  it('resolves visualizer packs with fallback to default or first pack', () => {
    const packs: VisualizerPack[] = [
      {
        meta: {
          id: 'minimal-flow',
          name: 'Minimal Flow',
          version: '1.0.0',
          author: 'Onkai',
          description: 'Default'
        },
        source: 'builtin',
        path: '/visualizers/minimal-flow',
        entry: 'index.js',
        context: '2d',
        requiredThemePackIds: []
      },
      {
        meta: {
          id: 'my-3d',
          name: 'My 3D',
          version: '1.0.0',
          author: 'User',
          description: 'WebGL'
        },
        source: 'user',
        path: '/visualizers/my-3d',
        entry: 'main.js',
        context: 'canvas',
        requiredThemePackIds: ['minimal-dark']
      }
    ]

    expect(resolveVisualizerPack(packs, 'my-3d')?.meta.id).toBe('my-3d')
    expect(resolveVisualizerPack(packs, 'uninstalled')?.meta.id).toBe('minimal-flow')
    expect(resolveVisualizerPack([packs[1]], 'uninstalled')?.meta.id).toBe('my-3d')
    expect(resolveVisualizerPack([], 'minimal-flow')).toBeNull()
  })
})
