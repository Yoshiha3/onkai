import { cpSync, existsSync, readdirSync, readFileSync, rmSync } from 'fs'
import { join } from 'path'
import type {
  BasePack,
  InstrumentDef,
  PackMetadata,
  SoundPack,
  ThemePack,
  ThemeTextureManifest,
  ThemeTextureSlice,
  ThemeTextureSlotDef,
  ThemeTextureSlotId,
  VisualizerContextType,
  VisualizerPack,
  VisualizerPreset
} from '@core/types'
import { parseJsonc } from '@packs/jsonc'
import { THEME_TEXTURE_EXTENSIONS, THEME_TEXTURE_SLOTS } from '@packs/themeTextures'
import { resolveSafePackAssetPath } from './pathSecurity'

export const VISUALIZER_ENTRY_EXTENSIONS = ['js', 'mjs'] as const
const SAFE_PACK_ID_RE = /^[a-zA-Z0-9._-]+$/

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isValidPackId(id: unknown): id is string {
  return typeof id === 'string' && id !== '.' && id !== '..' && SAFE_PACK_ID_RE.test(id)
}

function normalizeRelativeEntry(rawEntry: unknown): string {
  const raw =
    typeof rawEntry === 'string' && rawEntry.trim().length > 0 ? rawEntry.trim() : 'index.js'
  return raw
    .replace(/\\/g, '/')
    .split('/')
    .filter((segment) => segment.length > 0 && segment !== '.')
    .join('/')
}

function normalizeStringList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const result: string[] = []
  for (const item of raw) {
    if (typeof item !== 'string') continue
    const trimmed = item.trim()
    if (!trimmed || seen.has(trimmed)) continue
    seen.add(trimmed)
    result.push(trimmed)
  }
  return result
}

function readJsonIfExists<T>(filePath: string): T | undefined {
  if (!existsSync(filePath)) return undefined
  try {
    return parseJsonc<T>(readFileSync(filePath, 'utf-8'))
  } catch {
    return undefined
  }
}

function readFirstJson<T>(paths: readonly string[]): T | undefined {
  for (const p of paths) {
    const val = readJsonIfExists<T>(p)
    if (val !== undefined) return val
  }
  return undefined
}

function readFirstJsonByStem<T>(packDir: string, stems: readonly string[]): T | undefined {
  const candidates: string[] = []
  for (const stem of stems) {
    candidates.push(join(packDir, `${stem}.jsonc`), join(packDir, `${stem}.json`))
  }
  return readFirstJson<T>(candidates)
}

function readFirstText(paths: readonly string[]): string {
  for (const p of paths) {
    if (!existsSync(p)) continue
    try {
      return readFileSync(p, 'utf-8')
    } catch {
      // Skip unreadable file and try next candidate
    }
  }
  return ''
}

function loadPacksFromDirectory<T extends BasePack>(
  directory: string,
  buildPack: (packDir: string, meta: PackMetadata) => T | null
): T[] {
  if (!existsSync(directory)) return []

  const entries = readdirSync(directory, { withFileTypes: true })
  const packs: T[] = []

  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const packDir = join(directory, entry.name)
    const meta = readFirstJsonByStem<PackMetadata>(packDir, ['pack'])
    if (!isPlainObject(meta) || !isValidPackId(meta.id) || typeof meta.name !== 'string') {
      continue
    }
    const built = buildPack(packDir, meta)
    if (built) {
      packs.push(built)
    }
  }

  return packs.sort((a, b) => a.meta.name.localeCompare(b.meta.name))
}

function mergeBuiltinAndUserPacks<T extends BasePack>(
  builtinDir: string,
  userDir: string,
  loader: (directory: string, source: 'builtin' | 'user') => T[]
): T[] {
  const builtin = loader(builtinDir, 'builtin')
  const user = loader(userDir, 'user')

  // User packs with the same ID can replace builtin packs if desired
  const map = new Map<string, T>()
  for (const p of builtin) map.set(p.meta.id, p)
  for (const p of user) map.set(p.meta.id, p)
  return Array.from(map.values())
}

function parseOptionalTextureSlice(raw: unknown): ThemeTextureSlice | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw
  }
  if (
    Array.isArray(raw) &&
    raw.length === 4 &&
    raw.every((item) => typeof item === 'number' && Number.isFinite(item))
  ) {
    return [raw[0], raw[1], raw[2], raw[3]]
  }
  return undefined
}

function loadThemeTextures(packDir: string): ThemeTextureManifest | undefined {
  const rawConfig = readFirstJsonByStem<unknown>(packDir, ['textures'])
  const configObj = isPlainObject(rawConfig) ? rawConfig : undefined
  const rawOverrides = configObj && isPlainObject(configObj.slots) ? configObj.slots : undefined
  const pixelated = typeof configObj?.pixelated === 'boolean' ? configObj.pixelated : undefined

  const slots: Partial<Record<ThemeTextureSlotId, ThemeTextureSlotDef>> = {}
  let foundAnySlot = false

  for (const spec of THEME_TEXTURE_SLOTS) {
    let matchedRelativePath: string | null = null
    for (const ext of THEME_TEXTURE_EXTENSIONS) {
      const candidate = `textures/${spec.id}.${ext}`
      if (resolveSafePackAssetPath(packDir, candidate, THEME_TEXTURE_EXTENSIONS)) {
        matchedRelativePath = candidate
        break
      }
    }
    if (!matchedRelativePath) continue

    const overrideEntry = rawOverrides?.[spec.id]
    const overrideObj = isPlainObject(overrideEntry) ? overrideEntry : undefined
    const slice = parseOptionalTextureSlice(overrideObj?.slice)
    const tint = typeof overrideObj?.tint === 'boolean' ? overrideObj.tint : undefined

    slots[spec.id] = {
      relativePath: matchedRelativePath,
      ...(slice !== undefined ? { slice } : {}),
      ...(tint !== undefined ? { tint } : {})
    }
    foundAnySlot = true
  }

  if (!foundAnySlot && pixelated === undefined) {
    return undefined
  }

  return {
    ...(pixelated !== undefined ? { pixelated } : {}),
    slots
  }
}

export function loadThemePacksFromDirectory(
  directory: string,
  source: 'builtin' | 'user'
): ThemePack[] {
  return loadPacksFromDirectory(directory, (packDir, meta) => {
    const rawTokens = readFirstJsonByStem<unknown>(packDir, ['tokens', join('theme', 'tokens')])
    const tokens: Record<string, string> = {}
    if (isPlainObject(rawTokens)) {
      for (const [k, v] of Object.entries(rawTokens)) {
        if (typeof v === 'string') tokens[k] = v
      }
    }
    const overrideCss = readFirstText([
      join(packDir, 'override.css'),
      join(packDir, 'theme', 'override.css')
    ])
    const rawVisualizer = readFirstJsonByStem<unknown>(packDir, [
      'visualizer',
      join('visualizer', 'preset')
    ])
    const visualizer = isPlainObject(rawVisualizer)
      ? (rawVisualizer as Partial<VisualizerPreset>)
      : undefined
    const textures = loadThemeTextures(packDir)

    return { meta, source, path: packDir, tokens, overrideCss, visualizer, textures }
  })
}

export function loadSoundPacksFromDirectory(
  directory: string,
  source: 'builtin' | 'user'
): SoundPack[] {
  return loadPacksFromDirectory(directory, (packDir, meta) => {
    const rawInstruments = readFirstJsonByStem<unknown>(packDir, [
      'instruments',
      join('sounds', 'instruments')
    ])
    const instruments = Array.isArray(rawInstruments) ? (rawInstruments as InstrumentDef[]) : []
    return { meta, source, path: packDir, instruments }
  })
}

export function loadVisualizerPacksFromDirectory(
  directory: string,
  source: 'builtin' | 'user'
): VisualizerPack[] {
  return loadPacksFromDirectory(directory, (packDir, meta) => {
    const normalizedEntry = normalizeRelativeEntry(meta.entry)
    if (!resolveSafePackAssetPath(packDir, normalizedEntry, VISUALIZER_ENTRY_EXTENSIONS)) {
      return null
    }

    const context: VisualizerContextType = meta.context === 'canvas' ? 'canvas' : '2d'
    const requiredThemePackIds = normalizeStringList(meta.requiredThemePackIds)

    return {
      meta: {
        ...meta,
        entry: normalizedEntry,
        context,
        requiredThemePackIds
      },
      source,
      path: packDir,
      entry: normalizedEntry,
      context,
      requiredThemePackIds
    }
  })
}

export function loadAllThemePacks(builtinDir: string, userThemesDir: string): ThemePack[] {
  return mergeBuiltinAndUserPacks(builtinDir, userThemesDir, loadThemePacksFromDirectory)
}

export function loadAllSoundPacks(builtinDir: string, userSoundsDir: string): SoundPack[] {
  return mergeBuiltinAndUserPacks(builtinDir, userSoundsDir, loadSoundPacksFromDirectory)
}

export function loadAllVisualizerPacks(
  builtinDir: string,
  userVisualizersDir: string
): VisualizerPack[] {
  return mergeBuiltinAndUserPacks(builtinDir, userVisualizersDir, loadVisualizerPacksFromDirectory)
}

/**
 * Copies sample pack subdirectories into a user pack directory.
 * By default skips existing folders; pass `{ overwrite: true }` to regenerate
 * the sample packs cleanly without touching unrelated user packs.
 */
export function copySamplePacksToDirectory(
  sampleSubdir: string,
  targetDir: string,
  options?: { overwrite?: boolean }
): void {
  if (!existsSync(sampleSubdir)) return
  const entries = readdirSync(sampleSubdir, { withFileTypes: true })
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const destDir = join(targetDir, entry.name)
    if (existsSync(destDir)) {
      if (!options?.overwrite) continue
      rmSync(destDir, { recursive: true, force: true })
    }
    cpSync(join(sampleSubdir, entry.name), destDir, { recursive: true })
  }
}
