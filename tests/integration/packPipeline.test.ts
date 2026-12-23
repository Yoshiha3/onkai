// @vitest-environment jsdom
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  loadAllSoundPacks,
  loadAllThemePacks,
  loadAllVisualizerPacks
} from '../../src/main/packRepository'
import { SettingsRepository } from '../../src/main/settingsRepository'
import { DEFAULT_DRUM_LANE_DEFS, resolveDrumLanes } from '@core/drumKits'
import { mergeSoundPacks, mergeThemePacks } from '@packs/packMerger'
import { applyPackTheme } from '@packs/themeApplier'

describe('Theme & Sound Pack + Settings Pipeline (Integration)', () => {
  const tempDirs: string[] = []

  afterEach(() => {
    for (const d of tempDirs.splice(0)) {
      rmSync(d, { recursive: true, force: true })
    }
  })

  it('loads builtin + user theme/sound packs independently so disabling Minimal Light preserves all sounds', () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'onkai-pack-test-'))
    tempDirs.push(tempRoot)

    // Create a user custom theme pack in themes/
    const userThemeDir = join(tempRoot, 'themes', 'custom-accent')
    mkdirSync(userThemeDir, { recursive: true })
    writeFileSync(
      join(userThemeDir, 'pack.json'),
      JSON.stringify({
        id: 'custom-accent',
        name: 'Custom Accent',
        version: '0.1.0',
        author: 'User',
        description: 'Overrides only accent color'
      })
    )
    writeFileSync(
      join(userThemeDir, 'tokens.json'),
      JSON.stringify({ '--accent-primary': '#22aa88' })
    )
    writeFileSync(join(userThemeDir, 'override.css'), 'body { letter-spacing: 0.01em; }')

    // Create a user custom sound pack in sounds/
    const userSoundDir = join(tempRoot, 'sounds', 'retro-pack')
    mkdirSync(userSoundDir, { recursive: true })
    writeFileSync(
      join(userSoundDir, 'pack.json'),
      JSON.stringify({
        id: 'retro-pack',
        name: 'Retro Pack',
        version: '0.1.0',
        author: 'User',
        description: 'Adds a chiptune synth'
      })
    )
    writeFileSync(
      join(userSoundDir, 'instruments.json'),
      JSON.stringify([
        {
          id: 'retro-pulse',
          name: 'Retro Pulse',
          type: 'synth',
          synth: { waveform: 'square', attack: 0.004, decay: 0.1, sustain: 0.4, release: 0.1 }
        }
      ])
    )

    const builtinThemesDir = resolve(__dirname, '../../resources/themes')
    const builtinSoundsDir = resolve(__dirname, '../../resources/sounds')

    const themes = loadAllThemePacks(builtinThemesDir, join(tempRoot, 'themes'))
    expect(themes.map((p) => p.meta.id)).toEqual(
      expect.arrayContaining([
        'minimal-light',
        'minimal-dark',
        'pixel-8bit',
        'studio-monitor-theme',
        'custom-accent'
      ])
    )

    const pixelTheme = mergeThemePacks(themes, ['pixel-8bit'])
    expect(pixelTheme.tokens['--pr-note-radius']).toBe('0')
    expect(pixelTheme.textures.pixelated).toBe(true)
    expect(pixelTheme.textures.slots['ui-button']?.url).toBe(
      'onkai-theme://assets/packs/pixel-8bit/textures/ui-button.png'
    )
    expect(pixelTheme.textures.slots['pr-note']?.tint).toBe(true)
    expect(pixelTheme.textures.slots['pr-key-white']?.slice).toEqual([4, 4, 4, 4])
    expect(pixelTheme.textures.slots['ui-card']?.slice).toEqual([4, 4, 4, 4])
    expect(pixelTheme.overrideCss).toContain('DotGothic16-Regular.ttf')

    // Layering studio-monitor-theme over minimal-dark adds monitor tokens without changing base app colors
    const monitorOnDark = mergeThemePacks(themes, ['minimal-dark', 'studio-monitor-theme'])
    expect(monitorOnDark.tokens['--bg-app']).toBe('#16191f')
    expect(monitorOnDark.tokens['--viz-monitor-accent']).toBe('#2f8f83')
    expect(monitorOnDark.tokens['--viz-monitor-chroma']).toBe('#7b63a8')

    const sounds = loadAllSoundPacks(builtinSoundsDir, join(tempRoot, 'sounds'))
    expect(sounds.map((p) => p.meta.id)).toEqual(
      expect.arrayContaining(['default-sounds', 'chip-8bit', 'retro-pack'])
    )

    const mergedChipSounds = mergeSoundPacks(sounds, ['chip-8bit'])
    expect(
      mergedChipSounds.instruments.find((i) => i.id === 'chip-8bit:pulse-25')?.synth?.duty
    ).toBe(0.25)
    expect(
      mergedChipSounds.instruments.find((i) => i.id === 'chip-8bit:tri-4bit')?.synth?.quantizeSteps
    ).toBe(16)
    expect(
      mergedChipSounds.instruments.find((i) => i.id === 'chip-8bit:lfsr-metallic')?.synth?.noiseMode
    ).toBe('metallic')
    expect(
      mergedChipSounds.instruments.find((i) => i.id === 'chip-8bit:chip-drum-kit')?.drum?.lanes
        ?.length
    ).toBe(9)

    // Keep builtin basic-kit JSONC definition in sync with DEFAULT_DRUM_LANE_DEFS
    const builtinBasicKit = sounds
      .find((p) => p.meta.id === 'default-sounds')
      ?.instruments.find((i) => i.id === 'basic-kit')
    expect(builtinBasicKit?.drum?.lanes).toEqual(DEFAULT_DRUM_LANE_DEFS)

    // Activate Minimal Dark + Custom Accent on top of pinned Minimal Light base
    const mergedTheme = mergeThemePacks(themes, ['minimal-dark', 'custom-accent'])
    expect(mergedTheme.activeThemePackIds).toEqual([
      'minimal-light',
      'minimal-dark',
      'custom-accent'
    ])
    expect(mergedTheme.tokens['--bg-app']).toBe('#16191f')
    expect(mergedTheme.tokens['--accent-primary']).toBe('#22aa88')

    // Sounds are completely independent and always retain default-sounds + user pack without overriding
    const mergedSounds = mergeSoundPacks(sounds, ['retro-pack'])
    expect(mergedSounds.activeSoundPackIds).toEqual(['default-sounds', 'retro-pack'])
    expect(mergedSounds.instruments.some((i) => i.id === 'soft-sine')).toBe(true)
    expect(mergedSounds.instruments.some((i) => i.id === 'glass-bell')).toBe(true)
    expect(mergedSounds.instruments.some((i) => i.id === 'basic-kit')).toBe(true)
    expect(mergedSounds.instruments.some((i) => i.id === 'retro-pack:retro-pulse')).toBe(true)

    applyPackTheme(mergedTheme, document)
    expect(document.documentElement.style.getPropertyValue('--bg-app')).toBe('#16191f')
    expect(document.documentElement.style.getPropertyValue('--accent-primary')).toBe('#22aa88')
    const styleEl = document.getElementById('onkai-pack-override-css')
    expect(styleEl?.textContent).toContain('letter-spacing: 0.01em')

    // Disabling a theme pack removes previously applied custom tokens while retaining base Minimal Light tokens
    const withCustomToken = {
      ...mergedTheme,
      tokens: { ...mergedTheme.tokens, '--custom-ephemeral': '#ff00ff' }
    }
    applyPackTheme(withCustomToken, document)
    expect(document.documentElement.style.getPropertyValue('--custom-ephemeral')).toBe('#ff00ff')

    const darkOnBase = mergeThemePacks(themes, ['minimal-dark'])
    applyPackTheme(darkOnBase, document)
    expect(document.documentElement.style.getPropertyValue('--custom-ephemeral')).toBe('')
    expect(document.documentElement.style.getPropertyValue('--bg-app')).toBe('#16191f')
    expect(document.documentElement.style.getPropertyValue('--font-ui')).not.toBe('')
    expect(document.getElementById('onkai-pack-override-css')?.textContent).toBe('')
  })

  it('persists workspace settings, creates themes/sounds folders, and falls back cleanly on missing defaults', () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'onkai-settings-test-'))
    tempDirs.push(tempRoot)

    const userDataDir = join(tempRoot, 'userData')
    const defaultWorkspace = join(tempRoot, 'Documents', 'Onkai')
    const customWorkspace = join(tempRoot, 'CustomWorkspace')
    mkdirSync(userDataDir, { recursive: true })

    const repo = new SettingsRepository(userDataDir, defaultWorkspace)
    const initial = repo.load()
    expect(initial.workspaceDir).toBe(defaultWorkspace)
    expect(initial.activeThemePackIds).toEqual(['minimal-light'])
    expect(initial.visualizerRendererId).toBe('minimal-flow')
    expect(initial.noteLengthMode).toBe('last-used')
    expect(initial.noteInputMode).toBe('click')
    expect(initial.noteDrawKey).toBe('KeyA')
    expect(initial.saveMode).toBe('auto')
    expect(initial.autoCheckUpdates).toBe(true)

    repo.save({
      workspaceDir: customWorkspace,
      activeThemePackIds: ['minimal-dark'],
      visualizerRendererId: 'studio-monitor',
      noteLengthMode: 'grid-step',
      noteInputMode: 'key',
      noteDrawKey: 'KeyD',
      saveMode: 'manual',
      autoCheckUpdates: false
    })
    const reloaded = repo.load()
    expect(reloaded.workspaceDir).toBe(customWorkspace)
    expect(reloaded.activeThemePackIds).toEqual(['minimal-light', 'minimal-dark'])
    expect(reloaded.visualizerRendererId).toBe('studio-monitor')
    expect(reloaded.noteLengthMode).toBe('grid-step')
    expect(reloaded.noteInputMode).toBe('key')
    expect(reloaded.noteDrawKey).toBe('KeyD')
    expect(reloaded.saveMode).toBe('manual')
    expect(reloaded.autoCheckUpdates).toBe(false)

    // Invalid persisted values fall back to safe defaults
    writeFileSync(
      join(userDataDir, 'settings.json'),
      JSON.stringify({
        workspaceDir: customWorkspace,
        visualizerRendererId: '   ',
        noteInputMode: 'invalid',
        noteDrawKey: 'Space',
        autoCheckUpdates: 'invalid'
      })
    )
    const sanitized = repo.load()
    expect(sanitized.visualizerRendererId).toBe('minimal-flow')
    expect(sanitized.noteInputMode).toBe('click')
    expect(sanitized.noteDrawKey).toBe('KeyA')
    expect(sanitized.autoCheckUpdates).toBe(true)
  })

  it('seeds documented JSONC sample packs once without overwriting or resurrecting deleted samples', () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'onkai-sample-seed-'))
    tempDirs.push(tempRoot)

    const userDataDir = join(tempRoot, 'userData')
    const workspaceDir = join(tempRoot, 'Onkai')
    mkdirSync(userDataDir, { recursive: true })

    const samplesDir = resolve(__dirname, '../../resources/samples')
    const builtinThemesDir = resolve(__dirname, '../../resources/themes')
    const builtinSoundsDir = resolve(__dirname, '../../resources/sounds')

    const repo = new SettingsRepository(userDataDir, workspaceDir)
    expect(repo.seedSamplePacksIfNeeded(samplesDir)).toBe(true)

    // Seeded JSONC sample packs load cleanly alongside built-in packs
    const themes = loadAllThemePacks(builtinThemesDir, join(workspaceDir, 'themes'))
    const sampleTheme = themes.find((p) => p.meta.id === 'sample-theme')
    expect(sampleTheme).toBeDefined()
    expect(sampleTheme?.source).toBe('user')
    expect(sampleTheme?.tokens['--accent-primary']).toBe('#2a8c82')
    expect(sampleTheme?.visualizer?.waveColor).toBe('#2a8c82')

    const sounds = loadAllSoundPacks(builtinSoundsDir, join(workspaceDir, 'sounds'))
    const sampleSound = sounds.find((p) => p.meta.id === 'sample-sound')
    expect(sampleSound).toBeDefined()
    expect(sampleSound?.source).toBe('user')
    expect(sampleSound?.meta.inheritDefaultDrumLanes).toBe(true)
    expect(sampleSound?.instruments.map((i) => i.id)).toEqual([
      'sample-pure-sine',
      'sample-drum-kit'
    ])

    // Merged sample drum kit inherits 9 default lanes and appends custom "cowbell" lane
    const mergedSampleSounds = mergeSoundPacks(sounds, ['sample-sound'])
    const sampleDrum = mergedSampleSounds.instruments.find(
      (i) => i.id === 'sample-sound:sample-drum-kit'
    )
    expect(sampleDrum).toBeDefined()
    const resolvedLanes = resolveDrumLanes(sampleDrum)
    expect(resolvedLanes).toHaveLength(10)
    expect(resolvedLanes[9]).toMatchObject({ id: 'cowbell', label: 'Cowbell', pitch: 9 })

    // Sample visualizer pack is seeded alongside theme & sound samples
    const visualizers = loadAllVisualizerPacks(
      join(workspaceDir, 'nonexistent-builtin'),
      join(workspaceDir, 'visualizers')
    )
    const sampleVis = visualizers.find((p) => p.meta.id === 'sample-visualizer')
    expect(sampleVis).toBeDefined()
    expect(sampleVis?.source).toBe('user')
    expect(sampleVis?.entry).toBe('index.js')
    expect(sampleVis?.context).toBe('2d')

    // Deleting the sample pack and restarting does not resurrect it
    rmSync(join(workspaceDir, 'themes', 'sample-theme'), { recursive: true, force: true })
    const restartedRepo = new SettingsRepository(userDataDir, workspaceDir)
    expect(restartedRepo.seedSamplePacksIfNeeded(samplesDir)).toBe(false)
    const themesAfterDelete = loadAllThemePacks(builtinThemesDir, join(workspaceDir, 'themes'))
    expect(themesAfterDelete.some((p) => p.meta.id === 'sample-theme')).toBe(false)

    // Saving settings afterwards preserves the seeded flag
    const saved = restartedRepo.load()
    restartedRepo.save({ ...saved, noteLengthMode: 'grid-step' })
    const thirdRepo = new SettingsRepository(userDataDir, workspaceDir)
    expect(thirdRepo.seedSamplePacksIfNeeded(samplesDir)).toBe(false)
  })

  it('loads builtin and user visualizer packs with override, context, dependencies, and safe entry validation', () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'onkai-vispack-test-'))
    tempDirs.push(tempRoot)

    const builtinDir = join(tempRoot, 'builtin-visualizers')
    const userDir = join(tempRoot, 'user-visualizers')
    mkdirSync(join(builtinDir, 'minimal-flow'), { recursive: true })
    mkdirSync(join(userDir, 'minimal-flow-override'), { recursive: true })
    mkdirSync(join(userDir, 'webgl-3d'), { recursive: true })
    mkdirSync(join(userDir, 'bad-escape'), { recursive: true })
    mkdirSync(join(userDir, 'bad-id'), { recursive: true })
    mkdirSync(join(userDir, 'dot-id'), { recursive: true })
    mkdirSync(join(userDir, 'dotdot-id'), { recursive: true })

    writeFileSync(
      join(builtinDir, 'minimal-flow', 'pack.jsonc'),
      `{
        // Builtin minimal flow
        "id": "minimal-flow",
        "name": "Minimal Flow",
        "version": "1.0.0",
        "author": "Onkai",
        "description": "Builtin"
      }`
    )
    writeFileSync(join(builtinDir, 'minimal-flow', 'index.js'), 'export default () => {}')

    // User override with same ID replaces builtin
    writeFileSync(
      join(userDir, 'minimal-flow-override', 'pack.jsonc'),
      JSON.stringify({
        id: 'minimal-flow',
        name: 'Minimal Flow Custom',
        version: '2.0.0',
        author: 'User',
        description: 'Custom override'
      })
    )
    writeFileSync(join(userDir, 'minimal-flow-override', 'index.js'), 'export default () => {}')

    // User WebGL pack with custom entry and required themes
    mkdirSync(join(userDir, 'webgl-3d', 'src'), { recursive: true })
    writeFileSync(
      join(userDir, 'webgl-3d', 'pack.jsonc'),
      JSON.stringify({
        id: 'webgl-3d',
        name: 'WebGL 3D',
        version: '1.0.0',
        author: 'User',
        description: 'Three.js ready',
        entry: './src/main.mjs',
        context: 'canvas',
        requiredThemePackIds: ['minimal-dark', 'minimal-dark']
      })
    )
    writeFileSync(join(userDir, 'webgl-3d', 'src', 'main.mjs'), 'export default { render() {} }')

    // Escaping entry path must be rejected
    writeFileSync(
      join(userDir, 'bad-escape', 'pack.jsonc'),
      JSON.stringify({
        id: 'bad-escape',
        name: 'Bad Escape',
        version: '1.0.0',
        author: 'Evil',
        description: 'Tries path traversal',
        entry: '../webgl-3d/src/main.mjs'
      })
    )

    // Unsafe pack ID must be rejected
    writeFileSync(
      join(userDir, 'bad-id', 'pack.jsonc'),
      JSON.stringify({
        id: '../evil',
        name: 'Bad ID',
        version: '1.0.0',
        author: 'Evil',
        description: 'Invalid id'
      })
    )
    writeFileSync(join(userDir, 'bad-id', 'index.js'), 'export default () => {}')

    // Dot-only pack IDs must also be rejected so URL normalization cannot break pack lookup
    for (const [dirName, dotId] of [
      ['dot-id', '.'],
      ['dotdot-id', '..']
    ] as const) {
      writeFileSync(
        join(userDir, dirName, 'pack.jsonc'),
        JSON.stringify({
          id: dotId,
          name: `Dot ID ${dotId}`,
          version: '1.0.0',
          author: 'Evil',
          description: 'Dot-only id'
        })
      )
      writeFileSync(join(userDir, dirName, 'index.js'), 'export default () => {}')
    }

    const packs = loadAllVisualizerPacks(builtinDir, userDir)
    expect(packs.map((p) => p.meta.id)).toEqual(['minimal-flow', 'webgl-3d'])

    const overridden = packs.find((p) => p.meta.id === 'minimal-flow')
    expect(overridden?.source).toBe('user')
    expect(overridden?.meta.name).toBe('Minimal Flow Custom')
    expect(overridden?.context).toBe('2d')

    const webgl = packs.find((p) => p.meta.id === 'webgl-3d')
    expect(webgl?.entry).toBe('src/main.mjs')
    expect(webgl?.context).toBe('canvas')
    expect(webgl?.requiredThemePackIds).toEqual(['minimal-dark'])
  })
})
