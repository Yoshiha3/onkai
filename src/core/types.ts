export const PPQN = 480
export const BEATS_PER_BAR = 4
export const TICKS_PER_BAR = PPQN * BEATS_PER_BAR // 1920
export const MIN_BPM = 40
export const MAX_BPM = 300
export const MAX_BARS = 999
export const MIN_NOTE_DURATION_TICK = 30
export const TRACK_PALETTE_SIZE = 6

export type GridDivision = '1/4' | '1/8' | '1/16' | '1/32' | '1/6' | '1/12' | '1/24'

export interface GridDivisionOption {
  value: GridDivision
  label: string
  stepsPerBar: number
  isTriplet: boolean
}

export const GRID_DIVISIONS: readonly GridDivisionOption[] = [
  { value: '1/4', label: '1/4', stepsPerBar: 4, isTriplet: false },
  { value: '1/8', label: '1/8', stepsPerBar: 8, isTriplet: false },
  { value: '1/16', label: '1/16', stepsPerBar: 16, isTriplet: false },
  { value: '1/32', label: '1/32', stepsPerBar: 32, isTriplet: false },
  { value: '1/6', label: '1/6 (3連)', stepsPerBar: 6, isTriplet: true },
  { value: '1/12', label: '1/12 (3連)', stepsPerBar: 12, isTriplet: true },
  { value: '1/24', label: '1/24 (3連)', stepsPerBar: 24, isTriplet: true }
] as const

export type TrackType = 'synth' | 'drum'

export interface Note {
  id: string
  /** MIDI note number (0-127) for synth, or DrumLane pitch (0 .. DRUM_LANES.length - 1) for drum */
  pitch: number
  startTick: number
  durationTick: number
  /** 0.0 - 1.0 */
  velocity: number
}

export interface Track {
  id: string
  name: string
  type: TrackType
  instrumentId: string
  /** Index into theme track palette (--track-color-0 .. 5) */
  colorIndex: number
  /** 0.0 - 1.0 */
  volume: number
  muted: boolean
  solo: boolean
  notes: Note[]
}

export interface SoundPackRef {
  id: string
  name?: string
  version?: string
}

export interface ProjectVersionData {
  bpm: number
  bars: number
  loopEnabled: boolean
  /** Sound packs enabled/required for this version (default-sounds is always included) */
  soundPacks?: SoundPackRef[]
  tracks: Track[]
}

export interface ProjectVersion extends ProjectVersionData {
  id: string
  name: string
  updatedAtMs: number
}

export interface Project extends ProjectVersionData {
  title: string
  /** Currently active version ID inside `versions` */
  activeVersionId?: string
  /** All saved versions stored in this project */
  versions?: ProjectVersion[]
}

export interface DrumLane {
  pitch: number
  id: string
  label: string
  shortLabel: string
}

export const DRUM_LANES = [
  { pitch: 0, id: 'kick', label: 'Kick', shortLabel: 'BD' },
  { pitch: 1, id: 'snare', label: 'Snare', shortLabel: 'SD' },
  { pitch: 2, id: 'hihat-closed', label: 'Closed HH', shortLabel: 'CH' },
  { pitch: 3, id: 'hihat-open', label: 'Open HH', shortLabel: 'OH' },
  { pitch: 4, id: 'clap', label: 'Clap', shortLabel: 'CP' },
  { pitch: 5, id: 'rim', label: 'Rim', shortLabel: 'RM' },
  { pitch: 6, id: 'tom-low', label: 'Low Tom', shortLabel: 'LT' },
  { pitch: 7, id: 'tom-high', label: 'High Tom', shortLabel: 'HT' },
  { pitch: 8, id: 'cymbal', label: 'Cymbal', shortLabel: 'CY' }
] as const satisfies readonly DrumLane[]

export type DrumLaneId = (typeof DRUM_LANES)[number]['id']

export type SynthWaveform = 'sine' | 'square' | 'sawtooth' | 'triangle' | 'pulse' | 'lfsr-noise'

export type LfsrNoiseMode = 'normal' | 'metallic'

export type DrumNoiseSource = 'white' | 'lfsr-normal' | 'lfsr-metallic'

export interface SynthParams {
  waveform: SynthWaveform
  attack: number
  decay: number
  sustain: number
  release: number
  /** Pulse wave duty cycle (0.05 - 0.95, e.g. 0.125, 0.25, 0.5) when waveform is 'pulse' */
  duty?: number
  /** 15-bit LFSR feedback mode ('normal' | 'metallic') when waveform is 'lfsr-noise' */
  noiseMode?: LfsrNoiseMode
  /** Amplitude quantization step count (e.g. 16 for 4-bit stepped waveforms) */
  quantizeSteps?: number
  filterCutoff?: number
  detuneCents?: number
  gainScale?: number
}

export type DrumNoiseFilterType = 'highpass' | 'bandpass' | 'lowpass'

export interface DrumToneParams {
  waveform: SynthWaveform
  duty?: number
  quantizeSteps?: number
  startFreq: number
  endFreq?: number
  pitchDecay?: number
  decay: number
  gain?: number
}

export interface DrumNoiseParams {
  source?: DrumNoiseSource
  /** Clock frequency in Hz when source is 'lfsr-normal' or 'lfsr-metallic' */
  clockFreq?: number
  /** When true, decays over the placed note duration instead of a fixed decay time */
  followNoteDuration?: boolean
  filterType?: DrumNoiseFilterType
  filterFreq?: number
  filterEndFreq?: number
  filterQ?: number
  decay: number
  gain?: number
  burstOffsets?: readonly number[]
}

export interface DrumMetallicParams {
  freqs: readonly number[]
  filterFreq?: number
  decay: number
  gain?: number
}

export interface DrumLaneDef {
  id: string
  label?: string
  gainScale?: number
  tone?: DrumToneParams
  noise?: DrumNoiseParams
  metallic?: DrumMetallicParams
}

export interface DrumKitParams {
  gainScale?: number
  lanes?: readonly DrumLaneDef[]
}

export interface InstrumentDef {
  id: string
  name: string
  type: TrackType
  synth?: SynthParams
  drum?: DrumKitParams
  /** Populated by pack merging to identify the source pack */
  packId?: string
  packName?: string
  inheritDefaultDrumLanes?: boolean
}

export interface VisualizerPreset {
  /** @deprecated Visualizer selection is controlled by AppSettings.visualizerRendererId */
  rendererId?: string
  background: string
  waveColor: string
  gridColor: string
  noteOpacity: number
  rippleScale: number
  showWaveform: boolean
}

export interface VisualizerThemeIssue {
  packId: string
  packName?: string
  reason: 'missing' | 'disabled'
}

export const DEFAULT_THEME_PACK_ID = 'minimal-light'
export const DEFAULT_SOUND_PACK_ID = 'default-sounds'
export const DEFAULT_VISUALIZER_RENDERER_ID = 'minimal-flow'

export type VisualizerContextType = '2d' | 'canvas'

export interface PackMetadata {
  id: string
  name: string
  version: string
  author: string
  description: string
  /** Sound packs only: inherit default drum lanes for omitted lanes when true (default: false) */
  inheritDefaultDrumLanes?: boolean
  /** Visualizer packs only: relative entry JS path inside the pack directory (default: 'index.js') */
  entry?: string
  /** Visualizer packs only: canvas context mode ('2d' default, or 'canvas' for WebGL / custom) */
  context?: VisualizerContextType
  /** Visualizer packs only: theme pack IDs automatically toggled with this visualizer */
  requiredThemePackIds?: string[]
}

export interface BasePack {
  meta: PackMetadata
  source: 'builtin' | 'user'
  path: string
}

export type ThemeTextureSlotId =
  | 'ui-panel'
  | 'ui-card'
  | 'ui-card-selected'
  | 'ui-button'
  | 'ui-button-hover'
  | 'ui-button-active'
  | 'ui-input'
  | 'ui-bg-tile'
  | 'ui-slider-track'
  | 'ui-slider-thumb'
  | 'pr-note'
  | 'pr-note-selected'
  | 'pr-note-hit'
  | 'pr-key-white'
  | 'pr-key-black'
  | 'pr-key-active'
  | 'pr-key-drum'
  | 'pr-grid-tile'
  | 'pr-grid-alt-tile'
  | 'pr-playhead-cap'

export type ThemeTextureMode = 'nine-slice' | 'tile' | 'sprite'

export type ThemeTextureSlice = number | readonly [number, number, number, number]

export interface ThemeTextureSlotDef {
  /** Relative asset path inside the pack directory (e.g. "textures/ui-button.png") */
  relativePath: string
  slice?: ThemeTextureSlice
  tint?: boolean
}

export interface ThemeTextureManifest {
  pixelated?: boolean
  slots: Partial<Record<ThemeTextureSlotId, ThemeTextureSlotDef>>
}

export interface ResolvedThemeTextureSlot {
  url: string
  packId: string
  relativePath: string
  slice: readonly [number, number, number, number]
  tint: boolean
}

export interface MergedThemeTextures {
  pixelated: boolean
  slots: Partial<Record<ThemeTextureSlotId, ResolvedThemeTextureSlot>>
}

export interface ThemePack extends BasePack {
  tokens: Record<string, string>
  overrideCss: string
  visualizer?: Partial<VisualizerPreset>
  textures?: ThemeTextureManifest
}

export interface SoundPack extends BasePack {
  instruments: InstrumentDef[]
}

export interface VisualizerPack extends BasePack {
  /** Normalized relative entry JS path inside the pack directory */
  entry: string
  /** Canvas rendering context mode ('2d' | 'canvas') */
  context: VisualizerContextType
  /** Theme pack IDs automatically toggled with this visualizer */
  requiredThemePackIds: string[]
}

export interface MergedThemeConfig {
  activeThemePackIds: string[]
  tokens: Record<string, string>
  overrideCss: string
  visualizer: VisualizerPreset
  textures: MergedThemeTextures
}

export interface MergedSoundConfig {
  activeSoundPackIds: string[]
  instruments: InstrumentDef[]
  missingSoundPacks: SoundPackRef[]
}

export type WorkspaceFolderTarget =
  | 'workspace'
  | 'projects'
  | 'exports'
  | 'themes'
  | 'sounds'
  | 'visualizers'

export type NoteLengthMode = 'last-used' | 'grid-step'

export type NoteInputMode = 'click' | 'key'

export const DEFAULT_NOTE_INPUT_MODE: NoteInputMode = 'click'
export const DEFAULT_NOTE_DRAW_KEY = 'KeyA'

export function isValidNoteDrawKey(code: unknown): code is string {
  return typeof code === 'string' && /^Key[A-Z]$/.test(code)
}

export function formatNoteDrawKeyLabel(code: string): string {
  return isValidNoteDrawKey(code) ? code.slice(3) : DEFAULT_NOTE_DRAW_KEY.slice(3)
}

export type SaveMode = 'auto' | 'manual'

export interface ProjectSummary {
  filePath: string
  fileName: string
  title: string
  bpm: number
  bars: number
  trackCount: number
  updatedAtMs: number
}

export interface AppSettings {
  workspaceDir: string
  activeThemePackIds: string[]
  visualizerRendererId: string
  noteLengthMode: NoteLengthMode
  noteInputMode: NoteInputMode
  noteDrawKey: string
  saveMode: SaveMode
  autoCheckUpdates: boolean
}

export function createDefaultAppSettings(workspaceDir = ''): AppSettings {
  return {
    workspaceDir,
    activeThemePackIds: [DEFAULT_THEME_PACK_ID],
    visualizerRendererId: DEFAULT_VISUALIZER_RENDERER_ID,
    noteLengthMode: 'last-used',
    noteInputMode: DEFAULT_NOTE_INPUT_MODE,
    noteDrawKey: DEFAULT_NOTE_DRAW_KEY,
    saveMode: 'auto',
    autoCheckUpdates: true
  }
}
