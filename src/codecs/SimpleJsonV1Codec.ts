import {
  MAX_BARS,
  MAX_BPM,
  MIN_BPM,
  PPQN,
  type Project,
  type SoundPackRef,
  type Track
} from '@core/types'
import type { ProjectCodec } from './types'
import { isRecord, resolveTickScale, validateSoundPackRefs, validateTrack } from './validation'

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

export class SimpleJsonV1Codec implements ProjectCodec {
  readonly id = 'simple-json-v1'
  readonly label = 'Onkai Project v1 (.json)'
  readonly extensions = ['json'] as const

  canDecode(raw: string): boolean {
    try {
      const parsed: unknown = JSON.parse(raw)
      return isRecord(parsed) && isSupportedFormat(parsed.format)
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

    if (!isRecord(parsed) || !isSupportedFormat(parsed.format)) {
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

    const tickScale = resolveTickScale(parsed.ppqn)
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
