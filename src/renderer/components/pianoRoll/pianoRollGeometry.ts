import { clamp } from '@core/musicMath'
import { TRACK_TYPE_SPECS } from '@core/trackTypes'
import { PPQN, TICKS_PER_BAR, type Note } from '@core/types'

export const KEY_COL_WIDTH = 72
export const RULER_HEIGHT = 26
export const SYNTH_MIN_PITCH = TRACK_TYPE_SPECS.synth.minPitch
export const SYNTH_MAX_PITCH = TRACK_TYPE_SPECS.synth.maxPitch
export const SYNTH_ROW_HEIGHT = 22
export const DRUM_ROW_HEIGHT = 38
export const CREATE_DRAG_THRESHOLD_PX = 8

export const DEFAULT_PX_PER_BEAT = 84
export const MIN_PX_PER_BEAT = 32
export const MAX_PX_PER_BEAT = 240
export const ZOOM_BUTTON_STEP = 16
export const PINCH_ZOOM_SENSITIVITY = 0.008

export const AUTO_SCROLL_EDGE_PX = 36
export const AUTO_SCROLL_MAX_SPEED_PX = 18
export const PLAYHEAD_ANCHOR_RATIO = 0.28

export function clampPxPerBeat(pxPerBeat: number): number {
  return Math.round(clamp(pxPerBeat, MIN_PX_PER_BEAT, MAX_PX_PER_BEAT) * 100) / 100
}

export function computePinchZoomPxPerBeat(currentPxPerBeat: number, deltaY: number): number {
  const factor = Math.exp(-deltaY * PINCH_ZOOM_SENSITIVITY)
  return clampPxPerBeat(currentPxPerBeat * factor)
}

export function computeAnchoredScrollLeft(params: {
  anchorViewX: number
  currentScrollLeft: number
  oldPxPerBeat: number
  newPxPerBeat: number
}): number {
  const { anchorViewX, currentScrollLeft, oldPxPerBeat, newPxPerBeat } = params
  if (oldPxPerBeat <= 0 || newPxPerBeat <= 0) return Math.max(0, currentScrollLeft)
  const gridViewX = Math.max(0, anchorViewX - KEY_COL_WIDTH)
  const anchorGridX = currentScrollLeft + gridViewX
  const nextAnchorGridX = (anchorGridX / oldPxPerBeat) * newPxPerBeat
  return Math.max(0, nextAnchorGridX - gridViewX)
}

export function computeScrollLeftForTick(params: {
  tick: number
  pxPerTick: number
  viewWidth: number
  contentWidth: number
  anchorRatio?: number
}): number {
  const { tick, pxPerTick, viewWidth, contentWidth, anchorRatio = PLAYHEAD_ANCHOR_RATIO } = params
  if (pxPerTick <= 0) return 0
  const maxScrollLeft = Math.max(0, contentWidth - viewWidth)
  if (maxScrollLeft === 0) return 0
  const gridWidth = Math.max(0, viewWidth - KEY_COL_WIDTH)
  const target = Math.max(0, tick) * pxPerTick - gridWidth * anchorRatio
  return clamp(Math.round(target), 0, maxScrollLeft)
}

export function computeEdgeAutoScrollDelta(
  viewX: number,
  viewY: number,
  viewW: number,
  viewH: number
): { dx: number; dy: number } {
  let dx = 0
  let dy = 0

  const leftEdge = KEY_COL_WIDTH + AUTO_SCROLL_EDGE_PX
  const rightEdge = viewW - AUTO_SCROLL_EDGE_PX
  if (viewX < leftEdge) {
    const ratio = clamp((leftEdge - viewX) / AUTO_SCROLL_EDGE_PX, 0, 1.5)
    dx = -Math.ceil(Math.min(1, ratio) * AUTO_SCROLL_MAX_SPEED_PX)
  } else if (viewX > rightEdge) {
    const ratio = clamp((viewX - rightEdge) / AUTO_SCROLL_EDGE_PX, 0, 1.5)
    dx = Math.ceil(Math.min(1, ratio) * AUTO_SCROLL_MAX_SPEED_PX)
  }

  const topEdge = RULER_HEIGHT + AUTO_SCROLL_EDGE_PX
  const bottomEdge = viewH - AUTO_SCROLL_EDGE_PX
  if (viewY < topEdge) {
    const ratio = clamp((topEdge - viewY) / AUTO_SCROLL_EDGE_PX, 0, 1.5)
    dy = -Math.ceil(Math.min(1, ratio) * AUTO_SCROLL_MAX_SPEED_PX)
  } else if (viewY > bottomEdge) {
    const ratio = clamp((viewY - bottomEdge) / AUTO_SCROLL_EDGE_PX, 0, 1.5)
    dy = Math.ceil(Math.min(1, ratio) * AUTO_SCROLL_MAX_SPEED_PX)
  }

  return { dx, dy }
}

export interface PianoRollMetrics {
  isDrum: boolean
  minPitch: number
  maxPitch: number
  rowCount: number
  rowHeight: number
  pxPerTick: number
  totalTicks: number
  contentWidth: number
  contentHeight: number
}

export interface VisibleBounds {
  startTick: number
  endTick: number
  minPitch: number
  maxPitch: number
}

export interface NoteHitResult {
  note: Note
  isRightEdge: boolean
}

export function createPianoRollMetrics(
  isDrum: boolean,
  bars: number,
  pxPerBeat: number,
  drumLaneCount?: number
): PianoRollMetrics {
  const spec = isDrum ? TRACK_TYPE_SPECS.drum : TRACK_TYPE_SPECS.synth
  const minPitch = spec.minPitch
  const maxPitch =
    isDrum && typeof drumLaneCount === 'number' && drumLaneCount > 0
      ? drumLaneCount - 1
      : spec.maxPitch
  const rowCount = maxPitch - minPitch + 1
  const rowHeight = isDrum ? DRUM_ROW_HEIGHT : SYNTH_ROW_HEIGHT
  const pxPerTick = pxPerBeat / PPQN
  const totalTicks = bars * TICKS_PER_BAR

  return {
    isDrum,
    minPitch,
    maxPitch,
    rowCount,
    rowHeight,
    pxPerTick,
    totalTicks,
    contentWidth: Math.ceil(KEY_COL_WIDTH + totalTicks * pxPerTick + 32),
    contentHeight: RULER_HEIGHT + rowCount * rowHeight
  }
}

export function pitchToContentY(pitch: number, metrics: PianoRollMetrics): number {
  return RULER_HEIGHT + (metrics.maxPitch - pitch) * metrics.rowHeight
}

export function contentYToPitch(contentY: number, metrics: PianoRollMetrics): number {
  const row = Math.floor((contentY - RULER_HEIGHT) / metrics.rowHeight)
  return Math.max(metrics.minPitch, Math.min(metrics.maxPitch, metrics.maxPitch - row))
}

export function contentXToTick(contentX: number, metrics: PianoRollMetrics): number {
  return Math.max(0, Math.min(metrics.totalTicks, (contentX - KEY_COL_WIDTH) / metrics.pxPerTick))
}

export function computeVisibleBounds(
  metrics: PianoRollMetrics,
  scrollLeft: number,
  scrollTop: number,
  viewWidth: number,
  viewHeight: number
): VisibleBounds {
  const startTick = Math.max(0, scrollLeft / metrics.pxPerTick)
  const endTick = Math.min(
    metrics.totalTicks,
    (scrollLeft + Math.max(0, viewWidth - KEY_COL_WIDTH)) / metrics.pxPerTick + 1
  )
  const maxPitch = Math.min(
    metrics.maxPitch,
    metrics.maxPitch - Math.floor(Math.max(0, scrollTop - RULER_HEIGHT) / metrics.rowHeight) + 1
  )
  const minPitch = Math.max(
    metrics.minPitch,
    metrics.maxPitch - Math.ceil((scrollTop + viewHeight) / metrics.rowHeight) - 1
  )
  return { startTick, endTick, minPitch, maxPitch }
}

export function hitTestNote(
  notes: readonly Note[],
  contentX: number,
  contentY: number,
  metrics: PianoRollMetrics
): NoteHitResult | null {
  for (let i = notes.length - 1; i >= 0; i--) {
    const note = notes[i]
    const nx = KEY_COL_WIDTH + note.startTick * metrics.pxPerTick
    const nw = Math.max(10, note.durationTick * metrics.pxPerTick)
    const ny = pitchToContentY(note.pitch, metrics) + 2
    const nh = metrics.rowHeight - 4
    if (contentX >= nx && contentX <= nx + nw && contentY >= ny && contentY <= ny + nh) {
      return { note, isRightEdge: contentX >= nx + nw - 8 && nw >= 14 }
    }
  }
  return null
}
