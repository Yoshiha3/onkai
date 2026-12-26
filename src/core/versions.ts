import type {
  Note,
  Project,
  ProjectVersion,
  ProjectVersionData,
  SoundPackRef,
  Track
} from './types'

export const DEFAULT_VERSION_ID = 'version-1'
export const DEFAULT_VERSION_NAME_PREFIX = 'バージョン'

const VERSION_NUMBER_RE = new RegExp(`^${DEFAULT_VERSION_NAME_PREFIX}\\s+(\\d+)$`)

export interface NormalizedProject extends Project {
  activeVersionId: string
  versions: ProjectVersion[]
}

function cloneNote(note: Note): Note {
  return { ...note }
}

export function cloneTracks(tracks: readonly Track[]): Track[] {
  return tracks.map((track) => ({
    ...track,
    notes: track.notes.map(cloneNote)
  }))
}

function cloneSoundPacks(soundPacks?: readonly SoundPackRef[]): SoundPackRef[] | undefined {
  if (!soundPacks || soundPacks.length === 0) return undefined
  return soundPacks.map((ref) => ({ ...ref }))
}

function pickVersionData(source: ProjectVersionData): ProjectVersionData {
  const soundPacks =
    source.soundPacks && source.soundPacks.length > 0 ? source.soundPacks : undefined
  return {
    bpm: source.bpm,
    bars: source.bars,
    loopEnabled: source.loopEnabled,
    ...(soundPacks ? { soundPacks } : {}),
    tracks: source.tracks
  }
}

export function extractVersionData(source: ProjectVersionData): ProjectVersionData {
  const soundPacks = cloneSoundPacks(source.soundPacks)
  return {
    bpm: source.bpm,
    bars: source.bars,
    loopEnabled: source.loopEnabled,
    ...(soundPacks ? { soundPacks } : {}),
    tracks: cloneTracks(source.tracks)
  }
}

export function formatDefaultVersionName(index: number): string {
  return `${DEFAULT_VERSION_NAME_PREFIX} ${Math.max(1, Math.trunc(index))}`
}

/**
 * Ensures a project always has at least one version and a valid `activeVersionId`.
 * Existing top-level music fields are preserved as the active version when normalizing
 * legacy (v1) projects that had no `versions` array yet.
 * Returns already-normalized projects as-is to avoid redundant cloning on hot paths.
 */
export function ensureProjectVersions(
  project: Project,
  nowMs: number = Date.now()
): NormalizedProject {
  const rawVersions = project.versions
  if (!rawVersions || rawVersions.length === 0) {
    const initialData = pickVersionData(project)
    const initialVersion: ProjectVersion = {
      id: project.activeVersionId?.trim() || DEFAULT_VERSION_ID,
      name: formatDefaultVersionName(1),
      updatedAtMs: nowMs,
      ...initialData
    }
    return {
      title: project.title,
      ...initialData,
      activeVersionId: initialVersion.id,
      versions: [initialVersion]
    }
  }

  const matched =
    project.activeVersionId !== undefined
      ? rawVersions.find((v) => v.id === project.activeVersionId)
      : undefined
  if (matched) {
    return project as NormalizedProject
  }

  const active = rawVersions[0]
  return {
    ...project,
    activeVersionId: active.id,
    versions: rawVersions
  }
}

/**
 * Mirrors the current top-level music fields back into the active version entry
 * and updates its `updatedAtMs` timestamp using structural sharing.
 */
export function syncActiveVersion(project: Project, nowMs: number = Date.now()): NormalizedProject {
  const normalized = ensureProjectVersions(project, nowMs)
  const currentData = pickVersionData(normalized)
  const nextVersions = normalized.versions.map((version) =>
    version.id === normalized.activeVersionId
      ? {
          id: version.id,
          name: version.name,
          updatedAtMs: nowMs,
          ...currentData
        }
      : version
  )
  return {
    title: normalized.title,
    ...currentData,
    activeVersionId: normalized.activeVersionId,
    versions: nextVersions
  }
}

export function getActiveVersion(project: Project): ProjectVersion {
  const rawVersions = project.versions
  if (rawVersions && rawVersions.length > 0) {
    return rawVersions.find((v) => v.id === project.activeVersionId) ?? rawVersions[0]
  }
  const normalized = ensureProjectVersions(project)
  return normalized.versions[0]
}

/**
 * Returns the next sequential default version name (e.g. `バージョン 2`),
 * avoiding collisions with existing version names.
 */
export function getNextVersionName(versions: readonly ProjectVersion[]): string {
  const existingNames = new Set(versions.map((v) => v.name.trim()))
  let maxNumber = 0
  for (const version of versions) {
    const match = VERSION_NUMBER_RE.exec(version.name.trim())
    if (!match) continue
    const parsed = Number.parseInt(match[1], 10)
    if (Number.isFinite(parsed) && parsed > maxNumber) {
      maxNumber = parsed
    }
  }
  let candidateIndex = Math.max(versions.length + 1, maxNumber + 1)
  while (existingNames.has(formatDefaultVersionName(candidateIndex))) {
    candidateIndex++
  }
  return formatDefaultVersionName(candidateIndex)
}

/**
 * Duplicates the currently active version into a new version entry and switches to it.
 * The previous version remains untouched at its state before duplication.
 */
export function createDuplicatedVersion(
  project: Project,
  options: { id: string; name: string; nowMs?: number }
): NormalizedProject | null {
  const trimmedName = options.name.trim()
  if (!trimmedName) return null

  const nowMs = options.nowMs ?? Date.now()
  const normalized = ensureProjectVersions(project, nowMs)
  const currentData = extractVersionData(normalized)

  // Keep the source version intact with its latest music data before branching off
  const syncedSourceVersions = normalized.versions.map((version) =>
    version.id === normalized.activeVersionId
      ? {
          id: version.id,
          name: version.name,
          updatedAtMs: version.updatedAtMs,
          ...extractVersionData(currentData)
        }
      : version
  )

  const duplicated: ProjectVersion = {
    id: options.id,
    name: trimmedName,
    updatedAtMs: nowMs,
    ...extractVersionData(currentData)
  }

  return {
    title: normalized.title,
    ...extractVersionData(duplicated),
    activeVersionId: duplicated.id,
    versions: [...syncedSourceVersions, duplicated]
  }
}

/**
 * Switches the project's top-level music fields to the specified version.
 * Returns null if the version does not exist or is already active.
 */
export function switchProjectVersion(
  project: Project,
  versionId: string
): NormalizedProject | null {
  const normalized = ensureProjectVersions(project)
  if (normalized.activeVersionId === versionId) return null

  const target = normalized.versions.find((v) => v.id === versionId)
  if (!target) return null

  // Preserve current top-level state on the outgoing active version before switching
  const outgoingData = extractVersionData(normalized)
  const versions = normalized.versions.map((version) =>
    version.id === normalized.activeVersionId
      ? {
          id: version.id,
          name: version.name,
          updatedAtMs: version.updatedAtMs,
          ...outgoingData
        }
      : version
  )

  return {
    title: normalized.title,
    ...extractVersionData(target),
    activeVersionId: target.id,
    versions
  }
}

/**
 * Renames a version without altering its music data or `updatedAtMs`.
 */
export function renameProjectVersion(
  project: Project,
  versionId: string,
  newName: string
): NormalizedProject | null {
  const trimmed = newName.trim()
  if (!trimmed) return null

  const normalized = ensureProjectVersions(project)
  const existing = normalized.versions.find((v) => v.id === versionId)
  if (!existing || existing.name === trimmed) return null

  return {
    ...normalized,
    versions: normalized.versions.map((version) =>
      version.id === versionId ? { ...version, name: trimmed } : version
    )
  }
}

/**
 * Deletes a non-active version. The currently active version cannot be deleted.
 */
export function deleteProjectVersion(
  project: Project,
  versionId: string
): NormalizedProject | null {
  const normalized = ensureProjectVersions(project)
  if (normalized.versions.length <= 1) return null
  if (normalized.activeVersionId === versionId) return null
  if (!normalized.versions.some((v) => v.id === versionId)) return null

  return {
    ...normalized,
    versions: normalized.versions.filter((v) => v.id !== versionId)
  }
}

/**
 * Converts a single version into a standalone non-looping `Project` for audio preview playback.
 */
export function projectFromVersion(title: string, version: ProjectVersion): Project {
  const data = extractVersionData(version)
  return {
    title,
    ...data,
    loopEnabled: false
  }
}

export function countVersionNotes(version: ProjectVersionData): number {
  let total = 0
  for (const track of version.tracks) {
    total += track.notes.length
  }
  return total
}
