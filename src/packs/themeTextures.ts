import type { ThemeTextureMode, ThemeTextureSlice, ThemeTextureSlotId } from '@core/types'

export interface ThemeTextureSlotSpec {
  readonly id: ThemeTextureSlotId
  readonly target: 'dom' | 'pianoRoll'
  readonly mode: ThemeTextureMode
  readonly defaultSlice?: number
  readonly defaultTint?: boolean
}

/**
 * Single Source of Truth for filename-based theme texture slots.
 * Placing `textures/<id>.png` (or `.webp`) inside a theme pack automatically binds that slot.
 */
export const THEME_TEXTURE_SLOTS = [
  // DOM UI
  { id: 'ui-panel', target: 'dom', mode: 'nine-slice', defaultSlice: 3 },
  { id: 'ui-card', target: 'dom', mode: 'nine-slice', defaultSlice: 3 },
  { id: 'ui-card-selected', target: 'dom', mode: 'nine-slice', defaultSlice: 3 },
  { id: 'ui-button', target: 'dom', mode: 'nine-slice', defaultSlice: 3 },
  { id: 'ui-button-hover', target: 'dom', mode: 'nine-slice', defaultSlice: 3 },
  { id: 'ui-button-active', target: 'dom', mode: 'nine-slice', defaultSlice: 3 },
  { id: 'ui-input', target: 'dom', mode: 'nine-slice', defaultSlice: 3 },
  { id: 'ui-bg-tile', target: 'dom', mode: 'tile' },
  { id: 'ui-slider-track', target: 'dom', mode: 'nine-slice', defaultSlice: 2 },
  { id: 'ui-slider-thumb', target: 'dom', mode: 'sprite' },

  // Piano Roll (Canvas)
  { id: 'pr-note', target: 'pianoRoll', mode: 'nine-slice', defaultSlice: 3, defaultTint: true },
  {
    id: 'pr-note-selected',
    target: 'pianoRoll',
    mode: 'nine-slice',
    defaultSlice: 3,
    defaultTint: true
  },
  {
    id: 'pr-note-hit',
    target: 'pianoRoll',
    mode: 'nine-slice',
    defaultSlice: 3,
    defaultTint: true
  },
  { id: 'pr-key-white', target: 'pianoRoll', mode: 'nine-slice', defaultSlice: 3 },
  { id: 'pr-key-black', target: 'pianoRoll', mode: 'nine-slice', defaultSlice: 3 },
  {
    id: 'pr-key-active',
    target: 'pianoRoll',
    mode: 'nine-slice',
    defaultSlice: 3,
    defaultTint: true
  },
  { id: 'pr-key-drum', target: 'pianoRoll', mode: 'nine-slice', defaultSlice: 3 },
  { id: 'pr-grid-tile', target: 'pianoRoll', mode: 'tile' },
  { id: 'pr-grid-alt-tile', target: 'pianoRoll', mode: 'tile' },
  { id: 'pr-playhead-cap', target: 'pianoRoll', mode: 'sprite' }
] as const satisfies readonly ThemeTextureSlotSpec[]

export const THEME_TEXTURE_SLOT_MAP: ReadonlyMap<ThemeTextureSlotId, ThemeTextureSlotSpec> =
  new Map(THEME_TEXTURE_SLOTS.map((spec) => [spec.id, spec]))

export const THEME_TEXTURE_EXTENSIONS = ['png', 'webp'] as const

export function normalizeTextureSlice(
  raw: unknown,
  fallback = 3
): readonly [number, number, number, number] {
  const clampSlice = (n: number): number => Math.max(0, Math.min(64, Math.round(n)))
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const s = clampSlice(raw)
    return [s, s, s, s]
  }
  if (Array.isArray(raw) && raw.length === 4) {
    const nums = raw.map((v) =>
      typeof v === 'number' && Number.isFinite(v) ? clampSlice(v) : clampSlice(fallback)
    )
    return [nums[0], nums[1], nums[2], nums[3]]
  }
  const f = clampSlice(fallback)
  return [f, f, f, f]
}

export function formatCssSlice(
  slice: ThemeTextureSlice | undefined,
  fallback = 3
): {
  sliceValue: string
  widthValue: string
} {
  const [t, r, b, l] = normalizeTextureSlice(slice, fallback)
  return {
    sliceValue: `${t} ${r} ${b} ${l}`,
    widthValue: `${t}px ${r}px ${b}px ${l}px`
  }
}
