import type { Project, VisualizerPreset } from '@core/types'

export interface ActiveRipple {
  xRatio: number
  yRatio: number
  color: string
  createdAtMs: number
  strength: number
}

export interface VisualizerThemeColors {
  surface: string
  surfaceAlt: string
  border: string
  textPrimary: string
  textSecondary: string
  textMuted: string
  accent: string
  fontUi: string
  fontMono: string
  /** Merged CSS custom property tokens from active theme packs for visualizer-specific styling */
  readonly tokens?: Readonly<Record<string, string>>
}

export interface VisualizerFrameState {
  width: number
  height: number
  nowMs: number
  currentTick: number
  isPlaying: boolean
  project: Project
  trackColors: readonly string[]
  waveform: Uint8Array<ArrayBuffer>
  frequency?: Uint8Array<ArrayBuffer>
  ripples: readonly ActiveRipple[]
  theme?: VisualizerThemeColors
}

/**
 * Canvas 2D renderer interface implemented by built-in visualizer renderers.
 * Pack metadata (id, name, description, requiredThemePackIds) lives in each pack's `pack.jsonc`.
 */
export interface VisualizerRenderer {
  render(ctx: CanvasRenderingContext2D, frame: VisualizerFrameState, preset: VisualizerPreset): void
}
