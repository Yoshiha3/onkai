import { clamp } from '@core/musicMath'
import { TRACK_TYPE_SPECS } from '@core/trackTypes'
import { PPQN, TICKS_PER_BAR, type Note } from '@core/types'
import {
  clampPxPerBeat,
  DEFAULT_PX_PER_BEAT,
  MAX_PX_PER_BEAT,
  MIN_PX_PER_BEAT
} from '../../store/helpers'

export { clampPxPerBeat, DEFAULT_PX_PER_BEAT, MAX_PX_PER_BEAT, MIN_PX_PER_BEAT }

export const KEY_COL_WIDTH = 72
export const RULER_HEIGHT = 26
export const SYNTH_MIN_PITCH = TRACK_TYPE_SPECS.synth.minPitch
export const SYNTH_MAX_PITCH = TRACK_TYPE_SPECS.synth.maxPitch
export const SYNTH_ROW_HEIGHT = 22
export const DRUM_ROW_HEIGHT = 38
export const CREATE_DRAG_THRESHOLD_PX = 8

export const ZOOM_BUTTON_STEP = 16
export const PINCH_ZOOM_SENSITIVITY = 0.008

export const AUTO_SCROLL_EDGE_PX = 36
export const AUTO_SCROLL_MAX_SPEED_PX = 18
export const PLAYHEAD_ANCHOR_RATIO = 0.28
export const PLAYHEAD_MANUAL_SCROLL_TOLERANCE_PX = 2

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

export function hasManualHorizontalScroll(
  actualScrollLeft: number,
  expectedScrollLeft: number,
  tolerancePx = PLAYHEAD_MANUAL_SCROLL_TOLERANCE_PX
): boolean {
  return Math.abs(actualScrollLeft - expectedScrollLeft) > tolerancePx
}

export function computePlayheadFollowStep(params: {
  isFollowing: boolean
  isDragging: boolean
  currentScrollLeft: number
  lastFollowScrollLeft: number | null
  tick: number
  pxPerTick: number
  viewWidth: number
  contentWidth: number
  anchorRatio?: number
}): { isFollowing: boolean; nextScrollLeft: number | null } {
  if (!params.isFollowing || params.isDragging) {
    return { isFollowing: false, nextScrollLeft: null }
  }
  if (
    params.lastFollowScrollLeft !== null &&
    hasManualHorizontalScroll(params.currentScrollLeft, params.lastFollowScrollLeft)
  ) {
    return { isFollowing: false, nextScrollLeft: null }
  }
  return {
    isFollowing: true,
    nextScrollLeft: computeScrollLeftForTick({
      tick: params.tick,
      pxPerTick: params.pxPerTick,
      viewWidth: params.viewWidth,
      contentWidth: params.contentWidth,
      anchorRatio: params.anchorRatio
    })
  }
}

function computeAxisEdgeDelta(pos: number, lowEdge: number, highEdge: number): number {
  if (pos < lowEdge) {
    const ratio = clamp((lowEdge - pos) / AUTO_SCROLL_EDGE_PX, 0, 1)
    return -Math.ceil(ratio * AUTO_SCROLL_MAX_SPEED_PX)
  }
  if (pos > highEdge) {
    const ratio = clamp((pos - highEdge) / AUTO_SCROLL_EDGE_PX, 0, 1)
    return Math.ceil(ratio * AUTO_SCROLL_MAX_SPEED_PX)
  }
  return 0
}

export function computeEdgeAutoScrollDelta(
  viewX: number,
  viewY: number,
  viewW: number,
  viewH: number
): { dx: number; dy: number } {
  return {
    dx: computeAxisEdgeDelta(
      viewX,
      KEY_COL_WIDTH + AUTO_SCROLL_EDGE_PX,
      viewW - AUTO_SCROLL_EDGE_PX
    ),
    dy: computeAxisEdgeDelta(viewY, RULER_HEIGHT + AUTO_SCROLL_EDGE_PX, viewH - AUTO_SCROLL_EDGE_PX)
  }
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

export function tickToContentX(tick: number, metrics: PianoRollMetrics): number {
  return KEY_COL_WIDTH + tick * metrics.pxPerTick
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
    const nx = tickToContentX(note.startTick, metrics)
    const nw = Math.max(10, note.durationTick * metrics.pxPerTick)
    const ny = pitchToContentY(note.pitch, metrics) + 2
    const nh = metrics.rowHeight - 4
    if (contentX >= nx && contentX <= nx + nw && contentY >= ny && contentY <= ny + nh) {
      return { note, isRightEdge: contentX >= nx + nw - 8 && nw >= 14 }
    }
  }
  return null
}
