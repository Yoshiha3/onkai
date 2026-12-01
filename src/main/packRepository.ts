import { cpSync, existsSync, readdirSync, readFileSync, rmSync } from 'fs'
import { join } from 'path'
import type {
  InstrumentDef,
  PackMetadata,
  SoundPack,
  ThemePack,
  VisualizerContextType,
  VisualizerPack,
  VisualizerPreset
} from '@core/types'
import { parseJsonc } from '@packs/jsonc'
import { resolveSafePackAssetPath } from './pathSecurity'

export const VISUALIZER_ENTRY_EXTENSIONS = ['js', 'mjs'] as const
const SAFE_PACK_ID_RE = /^[a-zA-Z0-9._-]+$/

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

export function loadThemePacksFromDirectory(
  directory: string,
  source: 'builtin' | 'user'
): ThemePack[] {
  if (!existsSync(directory)) return []

  const entries = readdirSync(directory, { withFileTypes: true })
  const packs: ThemePack[] = []

  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const packDir = join(directory, entry.name)
    const meta = readFirstJsonByStem<PackMetadata>(packDir, ['pack'])
    if (!meta || typeof meta.id !== 'string' || typeof meta.name !== 'string') {
      continue
    }

    const tokens =
      readFirstJsonByStem<Record<string, string>>(packDir, ['tokens', join('theme', 'tokens')]) ??
      {}
    const overrideCss = readFirstText([
      join(packDir, 'override.css'),
      join(packDir, 'theme', 'override.css')
    ])
    const visualizer = readFirstJsonByStem<Partial<VisualizerPreset>>(packDir, [
      'visualizer',
      join('visualizer', 'preset')
    ])

    packs.push({
      meta,
      source,
      path: packDir,
      tokens,
      overrideCss,
      visualizer
    })
  }

  return packs.sort((a, b) => a.meta.name.localeCompare(b.meta.name))
}

export function loadSoundPacksFromDirectory(
  directory: string,
  source: 'builtin' | 'user'
): SoundPack[] {
  if (!existsSync(directory)) return []

  const entries = readdirSync(directory, { withFileTypes: true })
  const packs: SoundPack[] = []

  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const packDir = join(directory, entry.name)
    const meta = readFirstJsonByStem<PackMetadata>(packDir, ['pack'])
    if (!meta || typeof meta.id !== 'string' || typeof meta.name !== 'string') {
      continue
    }

    const instruments =
      readFirstJsonByStem<InstrumentDef[]>(packDir, [
        'instruments',
        join('sounds', 'instruments')
      ]) ?? []

    packs.push({
      meta,
      source,
      path: packDir,
      instruments
    })
  }

  return packs.sort((a, b) => a.meta.name.localeCompare(b.meta.name))
}

export function loadVisualizerPacksFromDirectory(
  directory: string,
  source: 'builtin' | 'user'
): VisualizerPack[] {
  if (!existsSync(directory)) return []

  const entries = readdirSync(directory, { withFileTypes: true })
  const packs: VisualizerPack[] = []

  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const packDir = join(directory, entry.name)
    const meta = readFirstJsonByStem<PackMetadata>(packDir, ['pack'])
    if (
      !meta ||
      typeof meta.id !== 'string' ||
      meta.id === '.' ||
      meta.id === '..' ||
      !SAFE_PACK_ID_RE.test(meta.id) ||
      typeof meta.name !== 'string'
    ) {
      continue
    }

    const normalizedEntry = normalizeRelativeEntry(meta.entry)
    if (!resolveSafePackAssetPath(packDir, normalizedEntry, VISUALIZER_ENTRY_EXTENSIONS)) {
      continue
    }

    const context: VisualizerContextType = meta.context === 'canvas' ? 'canvas' : '2d'
    const requiredThemePackIds = normalizeStringList(meta.requiredThemePackIds)

    packs.push({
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
    })
  }

  return packs.sort((a, b) => a.meta.name.localeCompare(b.meta.name))
}

export function loadAllThemePacks(builtinDir: string, userThemesDir: string): ThemePack[] {
  const builtin = loadThemePacksFromDirectory(builtinDir, 'builtin')
  const user = loadThemePacksFromDirectory(userThemesDir, 'user')

  // User packs with the same ID can replace builtin packs if desired
  const map = new Map<string, ThemePack>()
  for (const p of builtin) map.set(p.meta.id, p)
  for (const p of user) map.set(p.meta.id, p)
  return Array.from(map.values())
}

export function loadAllSoundPacks(builtinDir: string, userSoundsDir: string): SoundPack[] {
  const builtin = loadSoundPacksFromDirectory(builtinDir, 'builtin')
  const user = loadSoundPacksFromDirectory(userSoundsDir, 'user')

  // User packs with the same ID can replace builtin packs if desired
  const map = new Map<string, SoundPack>()
  for (const p of builtin) map.set(p.meta.id, p)
  for (const p of user) map.set(p.meta.id, p)
  return Array.from(map.values())
}

export function loadAllVisualizerPacks(
  builtinDir: string,
  userVisualizersDir: string
): VisualizerPack[] {
  const builtin = loadVisualizerPacksFromDirectory(builtinDir, 'builtin')
  const user = loadVisualizerPacksFromDirectory(userVisualizersDir, 'user')

  // User packs with the same ID can replace builtin packs if desired
  const map = new Map<string, VisualizerPack>()
  for (const p of builtin) map.set(p.meta.id, p)
  for (const p of user) map.set(p.meta.id, p)
  return Array.from(map.values())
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
