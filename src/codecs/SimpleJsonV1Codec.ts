import { isTrackType } from '@core/trackTypes'
import {
  MAX_BARS,
  MAX_BPM,
  MIN_BPM,
  PPQN,
  TRACK_PALETTE_SIZE,
  type Note,
  type Project,
  type SoundPackRef,
  type Track
} from '@core/types'
import type { ProjectCodec } from './types'

const FORMAT_ID = 'onkai/v1'
const LEGACY_FORMAT_ID = 'tone-bone/v1'
const SUPPORTED_FORMAT_IDS: ReadonlySet<string> = new Set([FORMAT_ID, LEGACY_FORMAT_ID])

function isSupportedFormat(format: unknown): boolean {
  return typeof format === 'string' && SUPPORTED_FORMAT_IDS.has(format)
}

interface SerializedProjectV1 {
  format: typeof FORMAT_ID
  ppqn: number
  title: string
  bpm: number
  bars: number
  loopEnabled: boolean
  soundPacks?: SoundPackRef[]
  tracks: Track[]
}

function validateSoundPackRefs(raw: unknown): SoundPackRef[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const refs: SoundPackRef[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (!isObject(item) || typeof item.id !== 'string') continue
    const id = item.id.trim()
    if (!id || seen.has(id)) continue
    seen.add(id)
    refs.push({
      id,
      ...(typeof item.name === 'string' && item.name.trim() ? { name: item.name.trim() } : {}),
      ...(typeof item.version === 'string' && item.version.trim()
        ? { version: item.version.trim() }
        : {})
    })
  }
  return refs.length > 0 ? refs : undefined
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null
}

function validateNote(raw: unknown, index: number, tickScale: number): Note {
  if (!isObject(raw)) {
    throw new Error(`Invalid note at index ${index}`)
  }
  const { id, pitch, startTick, durationTick, velocity } = raw
  if (
    typeof id !== 'string' ||
    typeof pitch !== 'number' ||
    !Number.isFinite(pitch) ||
    typeof startTick !== 'number' ||
    !Number.isFinite(startTick) ||
    typeof durationTick !== 'number' ||
    !Number.isFinite(durationTick)
  ) {
    throw new Error(`Invalid note fields at index ${index}`)
  }
  return {
    id,
    pitch: Math.round(pitch),
    startTick: Math.max(0, Math.round(startTick * tickScale)),
    durationTick: Math.max(1, Math.round(durationTick * tickScale)),
    velocity:
      typeof velocity === 'number' && Number.isFinite(velocity)
        ? Math.max(0, Math.min(1, velocity))
        : 0.8
  }
}

function normalizeColorIndex(raw: unknown, fallbackIndex: number): number {
  const value = typeof raw === 'number' && Number.isFinite(raw) ? Math.trunc(raw) : fallbackIndex
  return ((value % TRACK_PALETTE_SIZE) + TRACK_PALETTE_SIZE) % TRACK_PALETTE_SIZE
}

function validateTrack(raw: unknown, index: number, tickScale: number): Track {
  if (!isObject(raw)) {
    throw new Error(`Invalid track at index ${index}`)
  }
  if (
    typeof raw.id !== 'string' ||
    typeof raw.name !== 'string' ||
    !isTrackType(raw.type) ||
    typeof raw.instrumentId !== 'string' ||
    !Array.isArray(raw.notes)
  ) {
    throw new Error(`Invalid track fields at index ${index}`)
  }
  return {
    id: raw.id,
    name: raw.name,
    type: raw.type,
    instrumentId: raw.instrumentId,
    colorIndex: normalizeColorIndex(raw.colorIndex, index),
    volume:
      typeof raw.volume === 'number' && Number.isFinite(raw.volume)
        ? Math.max(0, Math.min(1, raw.volume))
        : 0.8,
    muted: Boolean(raw.muted),
    solo: Boolean(raw.solo),
    notes: raw.notes.map((n, i) => validateNote(n, i, tickScale))
  }
}

export class SimpleJsonV1Codec implements ProjectCodec {
  readonly id = 'simple-json-v1'
  readonly label = 'Onkai Project (.json)'
  readonly extensions = ['json'] as const

  canDecode(raw: string): boolean {
    try {
      const parsed: unknown = JSON.parse(raw)
      return isObject(parsed) && isSupportedFormat(parsed.format)
    } catch {
      return false
    }
  }

  encode(project: Project): string {
    const soundPacks = validateSoundPackRefs(project.soundPacks)
    const payload: SerializedProjectV1 = {
      format: FORMAT_ID,
      ppqn: PPQN,
      title: project.title,
      bpm: project.bpm,
      bars: project.bars,
      loopEnabled: project.loopEnabled,
      ...(soundPacks ? { soundPacks } : {}),
      tracks: project.tracks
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

    if (!isObject(parsed) || !isSupportedFormat(parsed.format)) {
      throw new Error(`Unsupported project format (expected ${FORMAT_ID})`)
    }
    if (
      typeof parsed.title !== 'string' ||
      typeof parsed.bpm !== 'number' ||
      !Number.isFinite(parsed.bpm) ||
      typeof parsed.bars !== 'number' ||
      !Number.isFinite(parsed.bars) ||
      !Array.isArray(parsed.tracks)
    ) {
      throw new Error('Project file is missing required fields')
    }

    let tickScale = 1
    if (parsed.ppqn !== undefined) {
      if (typeof parsed.ppqn !== 'number' || !Number.isFinite(parsed.ppqn) || parsed.ppqn <= 0) {
        throw new Error('Project file has an invalid PPQN value')
      }
      tickScale = PPQN / parsed.ppqn
    }

    const soundPacks = validateSoundPackRefs(parsed.soundPacks)
    return {
      title: parsed.title,
      bpm: Math.max(MIN_BPM, Math.min(MAX_BPM, parsed.bpm)),
      bars: Math.max(1, Math.min(MAX_BARS, Math.round(parsed.bars))),
      loopEnabled: typeof parsed.loopEnabled === 'boolean' ? parsed.loopEnabled : false,
      ...(soundPacks ? { soundPacks } : {}),
      tracks: parsed.tracks.map((t, i) => validateTrack(t, i, tickScale))
    }
  }
}
