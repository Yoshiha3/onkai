import type { getAudibleTrackIds, ticksToSeconds } from '@core/musicMath'
import type { DRUM_LANES, Project, VisualizerContextType, VisualizerPreset } from '@core/types'
import type { drawRoundedRect, pitchToVisualYRatio } from './canvasUtils'
import type { ActiveRipple, VisualizerFrameState, VisualizerThemeColors } from './types'

export const VISUALIZER_PROTOCOL_SCHEME = 'onkai-vis'
export const VISUALIZER_SANDBOX_HOST = 'sandbox'
export const VISUALIZER_SANDBOX_ORIGIN = `${VISUALIZER_PROTOCOL_SCHEME}://${VISUALIZER_SANDBOX_HOST}`
export const VISUALIZER_HOST_URL = `${VISUALIZER_SANDBOX_ORIGIN}/host.html`
export const VISUALIZER_HOST_SCRIPT_URL = `${VISUALIZER_SANDBOX_ORIGIN}/host.js`

export function buildVisualizerEntryUrl(packId: string, entry: string, nonce: number): string {
  const encodedEntry = entry
    .replace(/\\/g, '/')
    .split('/')
    .filter((segment) => segment.length > 0 && segment !== '.')
    .map(encodeURIComponent)
    .join('/')
  return `${VISUALIZER_SANDBOX_ORIGIN}/packs/${encodeURIComponent(packId)}/${encodedEntry}?v=${nonce}`
}

export interface VisualizerPluginFrameState extends VisualizerFrameState {
  dpr: number
}

export interface VisualizerPluginApi {
  readonly PPQN: number
  readonly BEATS_PER_BAR: number
  readonly TICKS_PER_BAR: number
  readonly DRUM_LANES: typeof DRUM_LANES
  readonly getAudibleTrackIds: typeof getAudibleTrackIds
  readonly ticksToSeconds: typeof ticksToSeconds
  readonly pitchToVisualYRatio: typeof pitchToVisualYRatio
  readonly drawRoundedRect: typeof drawRoundedRect
}

export type VisualizerRenderTarget = CanvasRenderingContext2D | HTMLCanvasElement

export type VisualizerPluginRenderFn<T extends VisualizerRenderTarget = VisualizerRenderTarget> = (
  target: T,
  frame: VisualizerPluginFrameState,
  preset: VisualizerPreset,
  api: VisualizerPluginApi
) => void

export interface VisualizerPluginLifecycle<
  T extends VisualizerRenderTarget = VisualizerRenderTarget
> {
  init?: (target: T, api: VisualizerPluginApi) => void
  render: VisualizerPluginRenderFn<T>
  dispose?: () => void
}

export type HostToSandboxMessage =
  | {
      type: 'init'
      packId: string
      entryUrl: string
      context: VisualizerContextType
      project: Project
      preset: VisualizerPreset
      trackColors: readonly string[]
      theme?: VisualizerThemeColors
      width: number
      height: number
      dpr: number
    }
  | {
      type: 'project'
      project: Project
    }
  | {
      type: 'theme'
      preset: VisualizerPreset
      trackColors: readonly string[]
      theme?: VisualizerThemeColors
    }
  | {
      type: 'resize'
      width: number
      height: number
      dpr: number
    }
  | {
      type: 'frame'
      nowMs: number
      currentTick: number
      isPlaying: boolean
      waveform: Uint8Array<ArrayBuffer>
      frequency: Uint8Array<ArrayBuffer>
      ripples: readonly ActiveRipple[]
    }

export type SandboxToHostMessage =
  | {
      type: 'ready'
      packId: string
    }
  | {
      type: 'error'
      packId: string
      phase: 'load' | 'render'
      message: string
    }

export function isSandboxToHostMessage(value: unknown): value is SandboxToHostMessage {
  if (!value || typeof value !== 'object') return false
  const msg = value as Record<string, unknown>
  if (typeof msg.packId !== 'string') return false
  if (msg.type === 'ready') return true
  if (
    msg.type === 'error' &&
    (msg.phase === 'load' || msg.phase === 'render') &&
    typeof msg.message === 'string'
  ) {
    return true
  }
  return false
}

/**
 * Normalizes a dynamically imported visualizer module (`export default`) into
 * a uniform `{ init?, render, dispose? }` lifecycle object.
 */
export function normalizeVisualizerPluginModule(mod: unknown): VisualizerPluginLifecycle {
  if (!mod || typeof mod !== 'object') {
    throw new Error('ビジュアライザモジュールがオブジェクトを返しませんでした')
  }
  const exported = (mod as { default?: unknown }).default
  if (typeof exported === 'function') {
    return {
      render: exported as VisualizerPluginRenderFn
    }
  }
  if (exported && typeof exported === 'object') {
    const candidate = exported as Record<string, unknown>
    if (typeof candidate.render === 'function') {
      return {
        init:
          typeof candidate.init === 'function'
            ? (candidate.init as VisualizerPluginLifecycle['init'])
            : undefined,
        render: candidate.render as VisualizerPluginRenderFn,
        dispose:
          typeof candidate.dispose === 'function'
            ? (candidate.dispose as VisualizerPluginLifecycle['dispose'])
            : undefined
      }
    }
  }
  throw new Error(
    'export default は render 関数、または { render(target, frame, preset, api) } オブジェクトである必要があります'
  )
}
