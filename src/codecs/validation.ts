import { isTrackType } from '@core/trackTypes'
import { PPQN, TRACK_PALETTE_SIZE, type Note, type SoundPackRef, type Track } from '@core/types'

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null
}

export function resolveTickScale(rawPpqn: unknown): number {
  if (rawPpqn === undefined) return 1
  if (typeof rawPpqn !== 'number' || !Number.isFinite(rawPpqn) || rawPpqn <= 0) {
    throw new Error('Project file has an invalid PPQN value')
  }
  return PPQN / rawPpqn
}

export function validateSoundPackRefs(raw: unknown): SoundPackRef[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const refs: SoundPackRef[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (!isRecord(item) || typeof item.id !== 'string') continue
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

export function validateNote(raw: unknown, index: number, tickScale: number): Note {
  if (!isRecord(raw)) {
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

export function validateTrack(raw: unknown, index: number, tickScale: number): Track {
  if (!isRecord(raw)) {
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
