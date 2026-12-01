import { getAudibleTrackIds, ticksToSeconds } from '@core/musicMath'
import {
  BEATS_PER_BAR,
  DRUM_LANES,
  PPQN,
  TICKS_PER_BAR,
  type Project,
  type VisualizerContextType,
  type VisualizerPreset
} from '@core/types'
import { drawRoundedRect, pitchToVisualYRatio } from '../canvasUtils'
import {
  normalizeVisualizerPluginModule,
  type HostToSandboxMessage,
  type SandboxToHostMessage,
  type VisualizerPluginApi,
  type VisualizerPluginLifecycle,
  type VisualizerRenderTarget
} from '../sandboxProtocol'
import type { VisualizerThemeColors } from '../types'

const PLUGIN_API: VisualizerPluginApi = Object.freeze({
  PPQN,
  BEATS_PER_BAR,
  TICKS_PER_BAR,
  DRUM_LANES,
  getAudibleTrackIds,
  ticksToSeconds,
  pitchToVisualYRatio,
  drawRoundedRect
})

const canvas = document.getElementById('stage-canvas') as HTMLCanvasElement | null

let activePackId = ''
let contextMode: VisualizerContextType = '2d'
let plugin: VisualizerPluginLifecycle | null = null
let renderTarget: VisualizerRenderTarget | null = null
let currentProject: Project | null = null
let currentPreset: VisualizerPreset | null = null
let currentTrackColors: readonly string[] = []
let currentTheme: VisualizerThemeColors | undefined
let logicalWidth = 1
let logicalHeight = 1
let currentDpr = 1
let hasFatalError = false

function postToParent(message: SandboxToHostMessage): void {
  window.parent.postMessage(message, '*')
}

function formatErr(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

function applyCanvasSize(width: number, height: number, dpr: number): void {
  logicalWidth = Math.max(1, width)
  logicalHeight = Math.max(1, height)
  currentDpr = Math.max(1, dpr || 1)
  if (!canvas) return
  const pixelW = Math.max(1, Math.floor(logicalWidth * currentDpr))
  const pixelH = Math.max(1, Math.floor(logicalHeight * currentDpr))
  if (canvas.width !== pixelW || canvas.height !== pixelH) {
    canvas.width = pixelW
    canvas.height = pixelH
  }
  canvas.style.width = `${logicalWidth}px`
  canvas.style.height = `${logicalHeight}px`
}

function fail(phase: 'load' | 'render', err: unknown): void {
  if (hasFatalError) return
  hasFatalError = true
  postToParent({
    type: 'error',
    packId: activePackId,
    phase,
    message: formatErr(err)
  })
}

async function handleInit(msg: Extract<HostToSandboxMessage, { type: 'init' }>): Promise<void> {
  if (plugin?.dispose) {
    try {
      plugin.dispose()
    } catch {
      // Ignore cleanup failures from previous plugin
    }
  }
  plugin = null
  renderTarget = null
  hasFatalError = false
  activePackId = msg.packId
  contextMode = msg.context
  currentProject = msg.project
  currentPreset = msg.preset
  currentTrackColors = msg.trackColors
  currentTheme = msg.theme

  if (!canvas) {
    fail('load', new Error('Canvas 要素が見つかりません'))
    return
  }

  applyCanvasSize(msg.width, msg.height, msg.dpr)

  try {
    const imported: unknown = await import(/* @vite-ignore */ msg.entryUrl)
    const loaded = normalizeVisualizerPluginModule(imported)
    if (contextMode === '2d') {
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        throw new Error('2D Canvas コンテキストを初期化できませんでした')
      }
      renderTarget = ctx
    } else {
      renderTarget = canvas
    }

    if (loaded.init) {
      loaded.init(renderTarget, PLUGIN_API)
    }

    if (contextMode === '2d' && currentPreset.background) {
      const ctx = renderTarget as CanvasRenderingContext2D
      ctx.save()
      ctx.setTransform(currentDpr, 0, 0, currentDpr, 0, 0)
      ctx.fillStyle = currentPreset.background
      ctx.fillRect(0, 0, logicalWidth, logicalHeight)
      ctx.restore()
    }

    plugin = loaded
    postToParent({ type: 'ready', packId: activePackId })
  } catch (err) {
    fail('load', err)
  }
}

function handleFrame(msg: Extract<HostToSandboxMessage, { type: 'frame' }>): void {
  if (hasFatalError || !plugin || !renderTarget || !currentProject || !currentPreset) {
    return
  }

  const frame = {
    width: logicalWidth,
    height: logicalHeight,
    dpr: currentDpr,
    nowMs: msg.nowMs,
    currentTick: msg.currentTick,
    isPlaying: msg.isPlaying,
    project: currentProject,
    trackColors: currentTrackColors,
    waveform: msg.waveform,
    frequency: msg.frequency,
    ripples: msg.ripples,
    theme: currentTheme
  }

  try {
    if (contextMode === '2d') {
      const ctx = renderTarget as CanvasRenderingContext2D
      ctx.save()
      ctx.setTransform(currentDpr, 0, 0, currentDpr, 0, 0)
      plugin.render(ctx, frame, currentPreset, PLUGIN_API)
      ctx.restore()
    } else {
      plugin.render(renderTarget, frame, currentPreset, PLUGIN_API)
    }
  } catch (err) {
    fail('render', err)
  }
}

window.addEventListener('error', (event) => {
  fail('render', event.error ?? event.message)
})

window.addEventListener('unhandledrejection', (event) => {
  fail('render', event.reason)
})

window.addEventListener('message', (event: MessageEvent<HostToSandboxMessage>) => {
  if (event.source !== window.parent) return
  const msg = event.data
  if (!msg || typeof msg !== 'object') return

  switch (msg.type) {
    case 'init':
      void handleInit(msg)
      break
    case 'project':
      currentProject = msg.project
      break
    case 'theme':
      currentPreset = msg.preset
      currentTrackColors = msg.trackColors
      currentTheme = msg.theme
      break
    case 'resize':
      applyCanvasSize(msg.width, msg.height, msg.dpr)
      break
    case 'frame':
      handleFrame(msg)
      break
  }
})
