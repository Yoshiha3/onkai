import {
  MAX_BARS,
  MAX_BPM,
  MIN_BPM,
  PPQN,
  type Project,
  type ProjectVersion,
  type SoundPackRef,
  type Track
} from '@core/types'
import { ensureProjectVersions, extractVersionData, formatDefaultVersionName } from '@core/versions'
import type { ProjectCodec } from './types'
import { isRecord, resolveTickScale, validateSoundPackRefs, validateTrack } from './validation'

const FORMAT_ID = 'onkai/v2'

interface SerializedVersionV2 {
  id: string
  name: string
  updatedAtMs: number
  bpm: number
  bars: number
  loopEnabled: boolean
  soundPacks?: SoundPackRef[]
  tracks: Track[]
}

interface SerializedProjectV2 {
  format: typeof FORMAT_ID
  ppqn: number
  title: string
  activeVersionId: string
  versions: SerializedVersionV2[]
}

function validateVersion(raw: unknown, index: number, tickScale: number): ProjectVersion {
  if (!isRecord(raw)) {
    throw new Error(`Invalid version at index ${index}`)
  }
  if (
    typeof raw.id !== 'string' ||
    !raw.id.trim() ||
    typeof raw.bpm !== 'number' ||
    !Number.isFinite(raw.bpm) ||
    typeof raw.bars !== 'number' ||
    !Number.isFinite(raw.bars) ||
    !Array.isArray(raw.tracks)
  ) {
    throw new Error(`Invalid version fields at index ${index}`)
  }

  const name =
    typeof raw.name === 'string' && raw.name.trim()
      ? raw.name.trim()
      : formatDefaultVersionName(index + 1)
  const updatedAtMs =
    typeof raw.updatedAtMs === 'number' && Number.isFinite(raw.updatedAtMs) && raw.updatedAtMs >= 0
      ? Math.round(raw.updatedAtMs)
      : 0
  const soundPacks = validateSoundPackRefs(raw.soundPacks)

  return {
    id: raw.id.trim(),
    name,
    updatedAtMs,
    bpm: Math.max(MIN_BPM, Math.min(MAX_BPM, raw.bpm)),
    bars: Math.max(1, Math.min(MAX_BARS, Math.round(raw.bars))),
    loopEnabled: typeof raw.loopEnabled === 'boolean' ? raw.loopEnabled : false,
    ...(soundPacks ? { soundPacks } : {}),
    tracks: raw.tracks.map((t, i) => validateTrack(t, i, tickScale))
  }
}

export class SimpleJsonV2Codec implements ProjectCodec {
  readonly id = 'simple-json-v2'
  readonly label = 'Onkai Project (.json)'
  readonly extensions = ['json'] as const

  canDecode(raw: string): boolean {
    try {
      const parsed: unknown = JSON.parse(raw)
      return isRecord(parsed) && parsed.format === FORMAT_ID
    } catch {
      return false
    }
  }

  encode(project: Project): string {
    const normalized = ensureProjectVersions(project)
    // Ensure the active version entry reflects the latest top-level music fields without duplicating them in JSON
    const activeData = extractVersionData(normalized)
    const versions: SerializedVersionV2[] = normalized.versions.map((version) => {
      const source = version.id === normalized.activeVersionId ? activeData : version
      const soundPacks = validateSoundPackRefs(source.soundPacks)
      return {
        id: version.id,
        name: version.name,
        updatedAtMs: version.updatedAtMs,
        bpm: source.bpm,
        bars: source.bars,
        loopEnabled: source.loopEnabled,
        ...(soundPacks ? { soundPacks } : {}),
        tracks: source.tracks
      }
    })

    const payload: SerializedProjectV2 = {
      format: FORMAT_ID,
      ppqn: PPQN,
      title: normalized.title,
      activeVersionId: normalized.activeVersionId,
      versions
    }
    return `${JSON.stringify(payload, null, 2)}\n`
  }

  decode(raw: string): Project {
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      throw new Error('Project file is not valid JSON')
    }

    if (!isRecord(parsed) || parsed.format !== FORMAT_ID) {
      throw new Error(`Unsupported project format (expected ${FORMAT_ID})`)
    }
    if (
      typeof parsed.title !== 'string' ||
      !Array.isArray(parsed.versions) ||
      parsed.versions.length === 0
    ) {
      throw new Error('Project file is missing required fields')
    }

    const tickScale = resolveTickScale(parsed.ppqn)
    const versions: ProjectVersion[] = []
    const seenIds = new Set<string>()
    for (let i = 0; i < parsed.versions.length; i++) {
      const version = validateVersion(parsed.versions[i], i, tickScale)
      if (seenIds.has(version.id)) continue
      seenIds.add(version.id)
      versions.push(version)
    }

    if (versions.length === 0) {
      throw new Error('Project file has no valid versions')
    }

    const requestedActiveId =
      typeof parsed.activeVersionId === 'string' ? parsed.activeVersionId.trim() : ''
    const activeVersion = versions.find((v) => v.id === requestedActiveId) ?? versions[0]

    return {
      title: parsed.title,
      ...extractVersionData(activeVersion),
      activeVersionId: activeVersion.id,
      versions
    }
  }
}
