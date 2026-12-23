import { isTrackType } from '@core/trackTypes'
import {
  DEFAULT_SOUND_PACK_ID,
  DEFAULT_THEME_PACK_ID,
  DEFAULT_VISUALIZER_RENDERER_ID,
  type BasePack,
  type InstrumentDef,
  type MergedSoundConfig,
  type MergedThemeConfig,
  type MergedThemeTextures,
  type Project,
  type ResolvedThemeTextureSlot,
  type SoundPack,
  type SoundPackRef,
  type ThemePack,
  type ThemeTextureSlotId,
  type VisualizerPack,
  type VisualizerPreset,
  type VisualizerThemeIssue
} from '@core/types'
import { buildThemeAssetUrl } from './themeProtocol'
import { normalizeTextureSlice, THEME_TEXTURE_SLOT_MAP } from './themeTextures'

export const EMPTY_MERGED_TEXTURES: MergedThemeTextures = {
  pixelated: false,
  slots: {}
}

export const FALLBACK_VISUALIZER_PRESET: VisualizerPreset = {
  background: '#f6f7f9',
  waveColor: '#3b6ea5',
  gridColor: '#e2e6ed',
  noteOpacity: 0.9,
  rippleScale: 1.0,
  showWaveform: true
}

/**
 * Resolves layered packs in merge order (lowest -> highest priority).
 * When `basePackId` exists in `allPacks`, it is ALWAYS pinned as the lowest base layer
 * so partial override packs always have a complete baseline underneath.
 */
function resolveLayeredPacks<T extends BasePack>(
  allPacks: readonly T[],
  activePackIds: readonly string[],
  basePackId: string
): T[] {
  const byId = new Map(allPacks.map((p) => [p.meta.id, p]))
  const orderedPacks: T[] = []
  const seen = new Set<string>()

  const basePack = byId.get(basePackId)
  if (basePack) {
    orderedPacks.push(basePack)
    seen.add(basePack.meta.id)
  }

  for (const id of activePackIds) {
    const pack = byId.get(id)
    if (pack && !seen.has(id)) {
      orderedPacks.push(pack)
      seen.add(id)
    }
  }

  if (orderedPacks.length === 0 && allPacks.length > 0) {
    orderedPacks.push(allPacks[0])
  }

  return orderedPacks
}

function mergeVisualizerPreset(
  base: VisualizerPreset,
  override: Partial<VisualizerPreset>
): VisualizerPreset {
  return {
    ...base,
    ...(typeof override.background === 'string' ? { background: override.background } : {}),
    ...(typeof override.waveColor === 'string' ? { waveColor: override.waveColor } : {}),
    ...(typeof override.gridColor === 'string' ? { gridColor: override.gridColor } : {}),
    ...(typeof override.noteOpacity === 'number' && Number.isFinite(override.noteOpacity)
      ? { noteOpacity: override.noteOpacity }
      : {}),
    ...(typeof override.rippleScale === 'number' && Number.isFinite(override.rippleScale)
      ? { rippleScale: override.rippleScale }
      : {}),
    ...(typeof override.showWaveform === 'boolean' ? { showWaveform: override.showWaveform } : {})
  }
}

/**
 * Merges active theme packs in order (lowest -> highest priority).
 * When `baseThemePackId` exists in `allPacks`, it is ALWAYS pinned as the lowest base layer.
 * Later packs override CSS tokens and visualizer fields while concatenating override CSS.
 */
export function mergeThemePacks(
  allPacks: readonly ThemePack[],
  activeThemePackIds: readonly string[],
  baseThemePackId = DEFAULT_THEME_PACK_ID
): MergedThemeConfig {
  const orderedPacks = resolveLayeredPacks(allPacks, activeThemePackIds, baseThemePackId)

  const tokens: Record<string, string> = {}
  const cssParts: string[] = []
  let visualizer: VisualizerPreset = { ...FALLBACK_VISUALIZER_PRESET }
  let pixelated = false
  const textureSlots: Partial<Record<ThemeTextureSlotId, ResolvedThemeTextureSlot>> = {}

  for (const pack of orderedPacks) {
    if (pack.tokens && typeof pack.tokens === 'object') {
      for (const [key, value] of Object.entries(pack.tokens)) {
        if (typeof value === 'string') {
          tokens[key] = value
        }
      }
    }
    if (typeof pack.overrideCss === 'string' && pack.overrideCss.trim().length > 0) {
      cssParts.push(`/* Theme Pack: ${pack.meta.id} */\n${pack.overrideCss}`)
    }
    if (pack.visualizer && typeof pack.visualizer === 'object') {
      visualizer = mergeVisualizerPreset(visualizer, pack.visualizer)
    }
    if (pack.textures && typeof pack.textures === 'object') {
      if (typeof pack.textures.pixelated === 'boolean') {
        pixelated = pack.textures.pixelated
      }
      for (const [rawId, def] of Object.entries(pack.textures.slots ?? {})) {
        if (!def || typeof def.relativePath !== 'string') continue
        const slotId = rawId as ThemeTextureSlotId
        const spec = THEME_TEXTURE_SLOT_MAP.get(slotId)
        if (!spec) continue
        textureSlots[slotId] = {
          url: buildThemeAssetUrl(pack.meta.id, def.relativePath),
          packId: pack.meta.id,
          relativePath: def.relativePath,
          slice: normalizeTextureSlice(def.slice, spec.defaultSlice ?? 3),
          tint: typeof def.tint === 'boolean' ? def.tint : (spec.defaultTint ?? false)
        }
      }
    }
  }

  return {
    activeThemePackIds: orderedPacks.map((p) => p.meta.id),
    tokens,
    overrideCss: cssParts.join('\n\n'),
    visualizer,
    textures: {
      pixelated,
      slots: textureSlots
    }
  }
}

/**
 * Resolves the active visualizer pack with graceful fallback to the default pack
 * or the first available pack when the selected ID is no longer installed.
 */
export function resolveVisualizerPack(
  allPacks: readonly VisualizerPack[],
  selectedId: string,
  defaultId = DEFAULT_VISUALIZER_RENDERER_ID
): VisualizerPack | null {
  return (
    allPacks.find((p) => p.meta.id === selectedId) ??
    allPacks.find((p) => p.meta.id === defaultId) ??
    allPacks[0] ??
    null
  )
}

/**
 * Updates active theme pack IDs when switching visualizers:
 * disables theme packs required only by the previous visualizer (excluding the pinned base),
 * and enables available theme packs required by the newly selected visualizer.
 */
export function applyVisualizerThemeDependencies(
  currentActiveThemeIds: readonly string[],
  availableThemePacks: readonly ThemePack[],
  prevRequiredIds: readonly string[] = [],
  nextRequiredIds: readonly string[] = [],
  baseThemePackId = DEFAULT_THEME_PACK_ID
): string[] {
  const availableIds = new Set(availableThemePacks.map((p) => p.meta.id))
  const nextRequiredSet = new Set(nextRequiredIds)
  const toRemove = new Set(
    prevRequiredIds.filter((id) => id !== baseThemePackId && !nextRequiredSet.has(id))
  )

  const result = currentActiveThemeIds.filter((id) => !toRemove.has(id))
  for (const id of nextRequiredIds) {
    if (availableIds.has(id) && !result.includes(id)) {
      result.push(id)
    }
  }
  return result
}

/**
 * Reports any theme packs required by the active visualizer that are either
 * uninstalled ('missing') or currently toggled off ('disabled').
 */
export function resolveVisualizerThemeIssues(
  requiredThemePackIds: readonly string[] | undefined,
  availableThemePacks: readonly ThemePack[],
  activeThemePackIds: readonly string[]
): VisualizerThemeIssue[] {
  if (!requiredThemePackIds || requiredThemePackIds.length === 0) return []
  const availableById = new Map(availableThemePacks.map((p) => [p.meta.id, p]))
  const activeSet = new Set(activeThemePackIds)
  const issues: VisualizerThemeIssue[] = []
  const seen = new Set<string>()

  for (const packId of requiredThemePackIds) {
    if (!packId || seen.has(packId)) continue
    seen.add(packId)
    const pack = availableById.get(packId)
    if (!pack) {
      issues.push({ packId, reason: 'missing' })
    } else if (!activeSet.has(packId)) {
      issues.push({ packId, packName: pack.meta.name, reason: 'disabled' })
    }
  }
  return issues
}

export type SoundPackCategory = 'both' | 'synth' | 'drum'

export function getSoundPackCategory(pack: SoundPack): SoundPackCategory {
  const instruments = Array.isArray(pack.instruments) ? pack.instruments : []
  const hasSynth = instruments.some((i) => i?.type === 'synth')
  const hasDrum = instruments.some((i) => i?.type === 'drum')
  if (hasSynth && hasDrum) return 'both'
  if (hasDrum) return 'drum'
  return 'synth'
}

export function extractSoundPackIdFromInstrumentId(instrumentId: string): string | null {
  const sep = instrumentId.indexOf(':')
  return sep > 0 ? instrumentId.slice(0, sep) : null
}

/**
 * Collects instruments from active sound packs without cross-pack overriding.
 * When `baseSoundPackId` exists in `allPacks`, it is ALWAYS pinned as the base pack so
 * standard instruments remain available. User pack instruments are namespaced as
 * `<packId>:<instrumentId>` so packs can be freely toggled without colliding.
 */
export function mergeSoundPacks(
  allPacks: readonly SoundPack[],
  activeSoundPackIds: readonly string[],
  baseSoundPackId = DEFAULT_SOUND_PACK_ID
): MergedSoundConfig {
  const orderedPacks = resolveLayeredPacks(allPacks, activeSoundPackIds, baseSoundPackId)

  const instruments: InstrumentDef[] = []
  const seenIds = new Set<string>()

  for (const pack of orderedPacks) {
    if (!Array.isArray(pack.instruments)) continue
    const isBase = pack.meta.id === baseSoundPackId
    const inheritDefaultDrumLanes = pack.meta.inheritDefaultDrumLanes === true
    for (const inst of pack.instruments) {
      if (!inst || typeof inst.id !== 'string' || !inst.id.trim() || !isTrackType(inst.type)) {
        continue
      }
      const resolvedId = isBase ? inst.id : `${pack.meta.id}:${inst.id}`
      if (seenIds.has(resolvedId)) continue
      seenIds.add(resolvedId)
      instruments.push({
        ...inst,
        id: resolvedId,
        packId: pack.meta.id,
        packName: pack.meta.name,
        ...(inst.type === 'drum' ? { inheritDefaultDrumLanes } : {})
      })
    }
  }

  return {
    activeSoundPackIds: orderedPacks.map((p) => p.meta.id),
    instruments,
    missingSoundPacks: []
  }
}

/**
 * Resolves the effective instruments and missing pack references for a specific project.
 * Project sound pack references and track instrumentIds are never mutated here so
 * missing packs can be restored cleanly once installed.
 */
export function resolveProjectSounds(
  project: Project,
  availablePacks: readonly SoundPack[],
  baseSoundPackId = DEFAULT_SOUND_PACK_ID
): MergedSoundConfig {
  const availableById = new Map(availablePacks.map((p) => [p.meta.id, p]))
  const requestedRefs = new Map<string, SoundPackRef>()

  for (const ref of project.soundPacks ?? []) {
    if (ref.id && ref.id !== baseSoundPackId && !requestedRefs.has(ref.id)) {
      requestedRefs.set(ref.id, ref)
    }
  }

  const availableActiveIds: string[] = []
  const missingById = new Map<string, SoundPackRef>()

  for (const [id, ref] of requestedRefs) {
    if (availableById.has(id)) {
      availableActiveIds.push(id)
    } else {
      missingById.set(id, ref)
    }
  }

  // Also detect uninstalled packs referenced directly by track instrumentIds (<packId>:<instId>)
  for (const track of project.tracks) {
    const packId = extractSoundPackIdFromInstrumentId(track.instrumentId)
    if (packId && packId !== baseSoundPackId && !availableById.has(packId)) {
      if (!missingById.has(packId)) {
        missingById.set(packId, { id: packId })
      }
    }
  }

  const merged = mergeSoundPacks(availablePacks, availableActiveIds, baseSoundPackId)
  return {
    ...merged,
    missingSoundPacks: Array.from(missingById.values())
  }
}

/**
 * Purely toggles a non-base sound pack reference on a project while keeping
 * `baseSoundPackId` pinned when any extra pack is active (and omitting `soundPacks`
 * when only the base pack remains).
 */
export function toggleProjectSoundPackRefs(
  project: Project,
  packId: string,
  availableSoundPacks: readonly SoundPack[],
  baseSoundPackId = DEFAULT_SOUND_PACK_ID
): Project {
  if (packId === baseSoundPackId) return project

  const existingExtras = (project.soundPacks ?? []).filter((r) => r.id !== baseSoundPackId)
  const hasPack = existingExtras.some((r) => r.id === packId)
  let nextExtras: SoundPackRef[]

  if (hasPack) {
    nextExtras = existingExtras.filter((r) => r.id !== packId)
  } else {
    const found = availableSoundPacks.find((pack) => pack.meta.id === packId)
    nextExtras = [
      ...existingExtras,
      found
        ? { id: found.meta.id, name: found.meta.name, version: found.meta.version }
        : { id: packId }
    ]
  }

  if (nextExtras.length === 0) {
    const { soundPacks: _removed, ...rest } = project
    return rest
  }

  const basePack = availableSoundPacks.find((pack) => pack.meta.id === baseSoundPackId)
  const baseRef: SoundPackRef = basePack
    ? { id: basePack.meta.id, name: basePack.meta.name, version: basePack.meta.version }
    : { id: baseSoundPackId }
  return { ...project, soundPacks: [baseRef, ...nextExtras] }
}
