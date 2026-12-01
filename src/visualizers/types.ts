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
 * Pluggable Stage Mode renderer interface.
 * Additional visual styles (neon, falling keys, geometric, etc.) can be registered
 * without touching React components.
 */
export interface VisualizerRenderer {
  readonly id: string
  readonly name: string
  readonly description: string
  /** Optional theme pack IDs automatically toggled with this visualizer */
  readonly requiredThemePackIds?: readonly string[]
  render(ctx: CanvasRenderingContext2D, frame: VisualizerFrameState, preset: VisualizerPreset): void
}
