import { describe, expect, it, vi } from 'vitest'
import { createDemoProject, createEmptyProject } from '@core/demoProject'
import { TRACK_TYPE_SPECS } from '@core/trackTypes'
import { DRUM_LANES } from '@core/types'
import { FALLBACK_VISUALIZER_PRESET } from '@packs/packMerger'
import {
  computeDrumLaneCount,
  drawRoundedRect,
  pitchToVisualYRatio
} from '@visualizers/canvasUtils'
import { MinimalFlowRenderer } from '@visualizers/MinimalFlowRenderer'
import { computePixelStageLayout, PixelStageRenderer } from '@visualizers/PixelStageRenderer'
import { StudioMonitorRenderer } from '@visualizers/StudioMonitorRenderer'
import { truncateText } from '@visualizers/studioMonitor/theme'
import {
  buildChromaPolygonIndices,
  buildKeyboardLayout,
  computeKeyboardRange,
  computeSpectrumBands,
  computeStudioMonitorLayout,
  findZeroCrossingIndex,
  formatTimeDisplay,
  getCircleOfFifthsIndex
} from '@visualizers/studioMonitorGeometry'
import {
  buildVisualizerEntryUrl,
  isSandboxToHostMessage,
  normalizeVisualizerPluginModule
} from '@visualizers/sandboxProtocol'

function createMockCanvas2DContext() {
  return {
    fillStyle: '',
    strokeStyle: '',
    globalAlpha: 1,
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    fillRect: vi.fn(),
    rect: vi.fn(),
    fillText: vi.fn(),
    measureText: vi.fn((text: string) => ({ width: text.length * 7 })),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arcTo: vi.fn(),
    arc: vi.fn(),
    closePath: vi.fn(),
    clip: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    save: vi.fn(),
    restore: vi.fn()
  } as unknown as CanvasRenderingContext2D & {
    fillRect: ReturnType<typeof vi.fn>
    fillText: ReturnType<typeof vi.fn>
    measureText: ReturnType<typeof vi.fn>
    arcTo: ReturnType<typeof vi.fn>
    arc: ReturnType<typeof vi.fn>
    fill: ReturnType<typeof vi.fn>
    stroke: ReturnType<typeof vi.fn>
  }
}

describe('canvasUtils', () => {
  it('maps synth and drum pitches monotonically and clamps out-of-range synth pitches', () => {
    const { minPitch, maxPitch } = TRACK_TYPE_SPECS.synth
    const lowSynth = pitchToVisualYRatio(minPitch, false)
    const midSynth = pitchToVisualYRatio(60, false)
    const highSynth = pitchToVisualYRatio(maxPitch, false)
    expect(highSynth).toBeLessThan(midSynth)
    expect(midSynth).toBeLessThan(lowSynth)

    // Out-of-range pitches clamp to range boundaries
    expect(pitchToVisualYRatio(0, false)).toBe(lowSynth)
    expect(pitchToVisualYRatio(127, false)).toBe(highSynth)

    // Drum lanes go upward as lane pitch increases
    const lane0 = pitchToVisualYRatio(0, true)
    const lastLane = pitchToVisualYRatio(DRUM_LANES.length - 1, true)
    expect(lastLane).toBeLessThan(lane0)

    // computeDrumLaneCount preserves baseline lane count and expands for higher custom pitches
    expect(computeDrumLaneCount([])).toBe(DRUM_LANES.length)
    expect(computeDrumLaneCount([{ pitch: 2 }, { pitch: 15 }])).toBe(16)
  })

  it('clamps corner radius in drawRoundedRect to half of min(width, height)', () => {
    const ctx = createMockCanvas2DContext()
    drawRoundedRect(ctx, 10, 20, 40, 10, 99)
    expect(ctx.arcTo).toHaveBeenCalledTimes(4)
    expect(ctx.arcTo).toHaveBeenNthCalledWith(1, 50, 20, 50, 30, 5)
    expect(ctx.closePath).toHaveBeenCalledTimes(1)
  })

  it('caches truncated canvas labels per context, font, and width', () => {
    const ctx = createMockCanvas2DContext()
    ctx.font = '10px monospace'
    const first = truncateText(ctx, 'Very Long Track Name', 50)
    const callsAfterFirst = ctx.measureText.mock.calls.length
    expect(first.endsWith('…')).toBe(true)

    const second = truncateText(ctx, 'Very Long Track Name', 50)
    expect(second).toBe(first)
    expect(ctx.measureText.mock.calls.length).toBe(callsAfterFirst)
  })
})

describe('MinimalFlowRenderer', () => {
  it('renders background, audible notes, active rings, live ripples, and waveform', () => {
    const renderer = new MinimalFlowRenderer()
    const ctx = createMockCanvas2DContext()
    const project = createDemoProject()
    // Mute one track to ensure getAudibleTrackIds filtering is respected
    project.tracks[1].muted = true

    const waveform = new Uint8Array(new ArrayBuffer(64))
    waveform.fill(140)

    renderer.render(
      ctx,
      {
        width: 800,
        height: 450,
        nowMs: 1000,
        currentTick: 0,
        isPlaying: true,
        project,
        trackColors: ['#4f8cff', '#ff6b6b'],
        waveform,
        ripples: [
          // Active ripple (age < 1)
          { xRatio: 0.28, yRatio: 0.5, color: '#4f8cff', createdAtMs: 800, strength: 1 },
          // Expired ripple (age >= 1) should be skipped
          { xRatio: 0.28, yRatio: 0.5, color: '#ff0000', createdAtMs: 100, strength: 1 }
        ]
      },
      { ...FALLBACK_VISUALIZER_PRESET, showWaveform: true }
    )

    expect(ctx.fillRect).toHaveBeenCalledWith(0, 0, 800, 450)
    expect(ctx.fill).toHaveBeenCalled()
    expect(ctx.arc).toHaveBeenCalled()
    expect(ctx.stroke).toHaveBeenCalled()
  })

  it('renders cleanly with loop disabled and waveform hidden', () => {
    const renderer = new MinimalFlowRenderer()
    const ctx = createMockCanvas2DContext()
    const project = createDemoProject()
    project.loopEnabled = false

    renderer.render(
      ctx,
      {
        width: 640,
        height: 360,
        nowMs: 500,
        currentTick: 480,
        isPlaying: false,
        project,
        trackColors: ['#4f8cff'],
        waveform: new Uint8Array(new ArrayBuffer(0)),
        ripples: []
      },
      { ...FALLBACK_VISUALIZER_PRESET, showWaveform: false }
    )

    expect(ctx.fillRect).toHaveBeenCalledWith(0, 0, 640, 360)
  })
})

describe('StudioMonitorRenderer', () => {
  it('computes keyboard range/layout, spectrum bands, zero-crossing index, and formatted time', () => {
    const emptyBands = computeSpectrumBands(undefined, 8)
    expect(emptyBands).toEqual([0, 0, 0, 0, 0, 0, 0, 0])

    const freq = new Uint8Array(new ArrayBuffer(256))
    freq.fill(128)
    const bands = computeSpectrumBands(freq, 16)
    expect(bands).toHaveLength(16)
    expect(bands.every((v) => v > 0 && v <= 1)).toBe(true)

    const wf = new Uint8Array(new ArrayBuffer(32))
    wf.set([120, 122, 127, 130, 140])
    expect(findZeroCrossingIndex(wf)).toBe(3)

    expect(formatTimeDisplay(0)).toBe('00:00.0')
    expect(formatTimeDisplay(72.46)).toBe('01:12.4')

    // Keyboard range fits demo synth notes with octave boundaries and >= 3 octaves
    const demo = createDemoProject()
    const range = computeKeyboardRange(demo, new Set(demo.tracks.map((t) => t.id)))
    expect(range.minPitch % 12).toBe(0)
    expect(range.maxPitch - range.minPitch).toBeGreaterThanOrEqual(36)

    const layout = buildKeyboardLayout(48, 60, 10, 200)
    expect(layout.orderedWhite).toHaveLength(8) // C3..C4
    expect(layout.orderedBlack).toHaveLength(5)
    expect(layout.slots.get(48)?.x).toBe(10)
    expect(layout.slots.get(49)?.isBlack).toBe(true)

    const withRhythm = computeStudioMonitorLayout(1280, 760, true)
    expect(withRhythm.rhythm).not.toBeNull()
    expect(withRhythm.chromaIsWide).toBe(false)
    expect(withRhythm.chroma.x).toBeGreaterThan(withRhythm.rhythm!.x)

    const withoutRhythm = computeStudioMonitorLayout(1280, 760, false)
    expect(withoutRhythm.rhythm).toBeNull()
    expect(withoutRhythm.chromaIsWide).toBe(true)
    expect(withoutRhythm.chroma.w).toBeGreaterThan(withRhythm.chroma.w)
  })

  it('renders falling note flow, split RHYTHM + ORBIT panels when drums exist, and meters', () => {
    const renderer = new StudioMonitorRenderer()
    const ctx = createMockCanvas2DContext()
    const project = createDemoProject()

    const waveform = new Uint8Array(new ArrayBuffer(128))
    for (let i = 0; i < waveform.length; i++) {
      waveform[i] = Math.round(128 + Math.sin(i / 6) * 40)
    }
    const frequency = new Uint8Array(new ArrayBuffer(256))
    frequency.fill(110)

    renderer.render(
      ctx,
      {
        width: 1280,
        height: 760,
        nowMs: 1000,
        currentTick: 490,
        isPlaying: true,
        project,
        trackColors: ['#3b6ea5', '#3c8d7a', '#c07a45'],
        waveform,
        frequency,
        ripples: [{ xRatio: 0.28, yRatio: 0.5, color: '#3b6ea5', createdAtMs: 850, strength: 0.9 }]
      },
      FALLBACK_VISUALIZER_PRESET
    )

    expect(ctx.fillRect).toHaveBeenCalledWith(0, 0, 1280, 760)
    const renderedTexts = ctx.fillText.mock.calls.map((args) => String(args[0]))
    expect(renderedTexts).toContain('NOTE FLOW')
    expect(renderedTexts).toContain('TIMELINE')
    expect(renderedTexts).toContain('RHYTHM')
    expect(renderedTexts).toContain('CHROMA')
    expect(renderedTexts).toContain('FIFTHS')
    expect(renderedTexts).toContain('SPECTRUM')
    expect(renderedTexts).toContain('OSCILLOSCOPE')
    expect(renderedTexts).toContain('TRACKS')
    expect(renderedTexts).toContain('BD')
  })

  it('expands CHROMA full-width without RHYTHM when a project has no audible drum notes', () => {
    expect(getCircleOfFifthsIndex(0)).toBe(0) // C
    expect(getCircleOfFifthsIndex(7)).toBe(1) // G
    expect(getCircleOfFifthsIndex(5)).toBe(11) // F
    expect(buildChromaPolygonIndices([4, 0, 7, 0])).toEqual([0, 1, 4])

    const renderer = new StudioMonitorRenderer()
    const ctx = createMockCanvas2DContext()
    const project = createEmptyProject()
    project.tracks[0].muted = true

    renderer.render(
      ctx,
      {
        width: 1100,
        height: 640,
        nowMs: 200,
        currentTick: 0,
        isPlaying: false,
        project,
        trackColors: ['#6b9ed4'],
        waveform: new Uint8Array(new ArrayBuffer(64)).fill(128),
        ripples: []
      },
      { ...FALLBACK_VISUALIZER_PRESET, background: '#16191f' }
    )

    expect(ctx.fillRect).toHaveBeenCalledWith(0, 0, 1100, 640)
    const renderedTexts = ctx.fillText.mock.calls.map((args) => String(args[0]))
    expect(renderedTexts).not.toContain('RHYTHM')
    expect(renderedTexts).toContain('CHROMA')
    expect(renderedTexts).toContain('FIFTHS')
    expect(renderedTexts).toContain('TONES')
    expect(renderedTexts).toContain('MUTE')
  })

  it('renders single-note and triad states cleanly in CHROMA without spoke lines or centroid dots', () => {
    const renderer = new StudioMonitorRenderer()
    const ctx = createMockCanvas2DContext()
    const project = createEmptyProject()
    // Single note C4 on bar 1
    project.tracks[0].notes = [
      { id: 's1', pitch: 60, startTick: 0, durationTick: 480, velocity: 0.8 }
    ]

    renderer.render(
      ctx,
      {
        width: 1100,
        height: 640,
        nowMs: 100,
        currentTick: 10,
        isPlaying: true,
        project,
        trackColors: ['#3b6ea5'],
        waveform: new Uint8Array(new ArrayBuffer(64)).fill(128),
        ripples: []
      },
      FALLBACK_VISUALIZER_PRESET
    )

    const singleTexts = ctx.fillText.mock.calls.map((args) => String(args[0]))
    expect(singleTexts).toContain('1 ACTIVE')
    expect(singleTexts).toContain('C')

    // Triad C-E-G
    project.tracks[0].notes = [
      { id: 'c1', pitch: 60, startTick: 0, durationTick: 480, velocity: 0.8 },
      { id: 'c2', pitch: 64, startTick: 0, durationTick: 480, velocity: 0.8 },
      { id: 'c3', pitch: 67, startTick: 0, durationTick: 480, velocity: 0.8 }
    ]
    ctx.fillText.mockClear()
    renderer.render(
      ctx,
      {
        width: 1100,
        height: 640,
        nowMs: 200,
        currentTick: 10,
        isPlaying: true,
        project,
        trackColors: ['#3b6ea5'],
        waveform: new Uint8Array(new ArrayBuffer(64)).fill(128),
        ripples: []
      },
      FALLBACK_VISUALIZER_PRESET
    )

    const triadTexts = ctx.fillText.mock.calls.map((args) => String(args[0]))
    expect(triadTexts).toContain('3 ACTIVE')
    expect(triadTexts).toContain('C · G · E')
  })

  it('applies visualizer-specific theme tokens when provided', () => {
    const renderer = new StudioMonitorRenderer()

    const ctx = createMockCanvas2DContext()
    const project = createEmptyProject()
    renderer.render(
      ctx,
      {
        width: 1100,
        height: 640,
        nowMs: 100,
        currentTick: 0,
        isPlaying: false,
        project,
        trackColors: ['#3b6ea5'],
        waveform: new Uint8Array(new ArrayBuffer(64)).fill(128),
        ripples: [],
        theme: {
          surface: '#ffffff',
          surfaceAlt: '#f1f3f7',
          border: '#e2e6ed',
          textPrimary: '#1e2430',
          textSecondary: '#5c6678',
          textMuted: '#8c96a8',
          accent: '#3b6ea5',
          fontUi: 'sans-serif',
          fontMono: 'monospace',
          tokens: {
            '--viz-monitor-accent': '#2f8f83',
            '--viz-monitor-chroma': '#7b63a8',
            '--viz-monitor-panel-radius': '14'
          }
        }
      },
      FALLBACK_VISUALIZER_PRESET
    )

    // Panel corners use the custom radius token (14)
    expect(ctx.arcTo.mock.calls.some((args) => args[4] === 14)).toBe(true)
  })
})

describe('PixelStageRenderer', () => {
  it('computes non-overlapping retro console panels below the HUD offset', () => {
    const layout = computePixelStageLayout(1280, 800)
    expect(layout.noteFlow.y).toBeGreaterThanOrEqual(60)
    expect(layout.scope.y).toBeGreaterThan(layout.noteFlow.y + layout.noteFlow.h)
    expect(layout.spectrum.x).toBeGreaterThan(layout.scope.x + layout.scope.w)
    expect(layout.channels.x).toBeGreaterThan(layout.spectrum.x + layout.spectrum.w)
  })

  it('renders note flow, quantized scope, LED spectrum, and channel meters', () => {
    const renderer = new PixelStageRenderer()
    const ctx = createMockCanvas2DContext()
    const project = createDemoProject()
    const waveform = new Uint8Array(new ArrayBuffer(256))
    const frequency = new Uint8Array(new ArrayBuffer(256))
    for (let i = 0; i < 256; i++) {
      waveform[i] = Math.round(128 + Math.sin(i * 0.15) * 90)
      frequency[i] = Math.max(0, 220 - i)
    }

    renderer.render(
      ctx,
      {
        width: 1280,
        height: 800,
        nowMs: 1000,
        currentTick: 0,
        isPlaying: true,
        project,
        trackColors: ['#38e8ff', '#ffc73d', '#ff528e'],
        waveform,
        frequency,
        ripples: [
          { xRatio: 0.26, yRatio: 0.5, color: '#38e8ff', createdAtMs: 850, strength: 1 },
          { xRatio: 0.26, yRatio: 0.5, color: '#ff4265', createdAtMs: 100, strength: 1 }
        ]
      },
      { ...FALLBACK_VISUALIZER_PRESET, background: '#2b2e36', waveColor: '#38e8ff' }
    )

    expect(ctx.fillRect).toHaveBeenCalledWith(0, 0, 1280, 800)
    const renderedLabels = ctx.fillText.mock.calls.map((args) => String(args[0]))
    expect(renderedLabels).toContain('NOTE FLOW')
    expect(renderedLabels).toContain('OSCILLOSCOPE')
    expect(renderedLabels).toContain('SPECTRUM LED')
    expect(renderedLabels).toContain('CHANNELS')
  })

  it('renders cleanly without throwing when project has zero tracks', () => {
    const renderer = new PixelStageRenderer()
    const ctx = createMockCanvas2DContext()
    const project = { ...createEmptyProject(), tracks: [] }

    expect(() =>
      renderer.render(
        ctx,
        {
          width: 1280,
          height: 800,
          nowMs: 1000,
          currentTick: 0,
          isPlaying: false,
          project,
          trackColors: ['#38e8ff'],
          waveform: new Uint8Array(new ArrayBuffer(64)).fill(128),
          frequency: new Uint8Array(new ArrayBuffer(64)),
          ripples: []
        },
        FALLBACK_VISUALIZER_PRESET
      )
    ).not.toThrow()

    const renderedLabels = ctx.fillText.mock.calls.map((args) => String(args[0]))
    expect(renderedLabels).toContain('NO TRACKS')
  })
})

describe('Visualizer sandbox protocol helpers', () => {
  it('builds normalized entry URLs and validates sandbox messages', () => {
    expect(buildVisualizerEntryUrl('my-vis', './src/main.js', 3)).toBe(
      'onkai-vis://sandbox/packs/my-vis/src/main.js?v=3'
    )
    expect(isSandboxToHostMessage({ type: 'ready', packId: 'minimal-flow' })).toBe(true)
    expect(
      isSandboxToHostMessage({
        type: 'error',
        packId: 'my-vis',
        phase: 'render',
        message: 'boom'
      })
    ).toBe(true)
    expect(isSandboxToHostMessage({ type: 'unknown', packId: 'x' })).toBe(false)
    expect(isSandboxToHostMessage(null)).toBe(false)
  })

  it('normalizes function and lifecycle object exports and rejects invalid modules', () => {
    const fn = vi.fn()
    expect(normalizeVisualizerPluginModule({ default: fn }).render).toBe(fn)

    const init = vi.fn()
    const dispose = vi.fn()
    const lifecycle = normalizeVisualizerPluginModule({
      default: { init, render: fn, dispose }
    })
    expect(lifecycle).toEqual({ init, render: fn, dispose })

    expect(() => normalizeVisualizerPluginModule({})).toThrow()
    expect(() => normalizeVisualizerPluginModule({ default: { init } })).toThrow()
  })
})
