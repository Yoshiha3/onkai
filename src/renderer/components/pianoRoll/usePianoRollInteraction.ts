import { useCallback, useEffect, useRef, type MouseEvent, type RefObject } from 'react'
import type { Track } from '@core/types'
import { audioEngine } from '../../audioContext'
import { isTextInputTarget } from '../../shortcuts'
import { projectStore } from '../../store/useProjectStore'
import { computeEdgeAutoScrollDelta, type PianoRollMetrics } from './pianoRollGeometry'
import {
  createInteractionSession,
  finishPianoRollDrag,
  handlePianoRollKeyDrawStart,
  handlePianoRollPointerDown,
  handlePianoRollPointerMove,
  type InteractionEnv,
  type InteractionSession,
  type PointerCoords
} from './pianoRollInteraction'

interface UsePianoRollInteractionParams {
  scrollRef: RefObject<HTMLDivElement | null>
  canvasRef: RefObject<HTMLCanvasElement | null>
  track: Track | undefined
  metrics: PianoRollMetrics
  onRedraw?: () => void
}

type DragEndTrigger = { kind: 'pointer' } | { kind: 'key'; code: string }

export function usePianoRollInteraction({
  scrollRef,
  canvasRef,
  track,
  metrics,
  onRedraw
}: UsePianoRollInteractionParams) {
  const sessionRef = useRef<InteractionSession>(createInteractionSession())
  const isDraggingRef = useRef(false)
  const dragTrackIdRef = useRef<string | null>(null)
  const pointerClientRef = useRef<{ x: number; y: number } | null>(null)
  const hoverClientRef = useRef<{ x: number; y: number } | null>(null)
  const autoScrollRafRef = useRef<number | null>(null)
  const cleanupDragListenersRef = useRef<(() => void) | null>(null)

  const latestRef = useRef({ track, metrics, onRedraw })
  latestRef.current = { track, metrics, onRedraw }

  const getCoordsFromClient = useCallback(
    (clientX: number, clientY: number): PointerCoords | null => {
      const canvas = canvasRef.current
      if (!canvas) return null
      const rect = canvas.getBoundingClientRect()
      const viewX = clientX - rect.left
      const viewY = clientY - rect.top
      const scrollLeft = scrollRef.current?.scrollLeft ?? 0
      const scrollTop = scrollRef.current?.scrollTop ?? 0
      return {
        viewX,
        viewY,
        contentX: viewX + scrollLeft,
        contentY: viewY + scrollTop
      }
    },
    [canvasRef, scrollRef]
  )

  const buildEnv = useCallback((activeTrack: Track): InteractionEnv => {
    const state = projectStore.getState()
    return {
      track: activeTrack,
      metrics: latestRef.current.metrics,
      gridDivision: state.gridDivision,
      toolMode: state.pianoRollToolMode,
      selectedNoteIds: state.selectedNoteIds,
      noteLengthMode: state.settings.noteLengthMode,
      noteInputMode: state.settings.noteInputMode,
      lastNoteDurationTick: state.lastNoteDurationTick,
      addNote: state.addNote,
      updateNote: state.updateNote,
      deleteNote: state.deleteNote,
      setSelectedNoteIds: state.setSelectedNoteIds,
      setLastNoteDurationTick: state.setLastNoteDurationTick,
      commitTrackNotes: (trackId, notes) => {
        const latest = projectStore.getState()
        latest.commitProjectSnapshot({
          ...latest.project,
          tracks: latest.project.tracks.map((t) => (t.id === trackId ? { ...t, notes } : t))
        })
      },
      getLatestTrackNotes: (trackId) =>
        projectStore.getState().project.tracks.find((t) => t.id === trackId)?.notes ?? null,
      seek: (tick) => audioEngine.seek(tick),
      previewNote: (targetTrack, pitch, durationSeconds) =>
        audioEngine.previewNote(targetTrack, pitch, durationSeconds)
    }
  }, [])

  const stopActiveDragTracking = useCallback((): void => {
    isDraggingRef.current = false
    dragTrackIdRef.current = null
    pointerClientRef.current = null
    if (autoScrollRafRef.current !== null) {
      cancelAnimationFrame(autoScrollRafRef.current)
      autoScrollRafRef.current = null
    }
    if (cleanupDragListenersRef.current) {
      cleanupDragListenersRef.current()
      cleanupDragListenersRef.current = null
    }
  }, [])

  const finishDrag = useCallback((): void => {
    const dragTrackId = dragTrackIdRef.current
    stopActiveDragTracking()
    const activeTrack = latestRef.current.track
    if (!activeTrack || (dragTrackId !== null && activeTrack.id !== dragTrackId)) {
      sessionRef.current = createInteractionSession()
      latestRef.current.onRedraw?.()
      return
    }
    finishPianoRollDrag(sessionRef.current, buildEnv(activeTrack))
    latestRef.current.onRedraw?.()
  }, [buildEnv, stopActiveDragTracking])

  const startActiveDragTracking = useCallback(
    (trackId: string, endTrigger: DragEndTrigger): void => {
      stopActiveDragTracking()
      isDraggingRef.current = true
      dragTrackIdRef.current = trackId

      const syncPointerAtClient = (clientX: number, clientY: number): void => {
        const activeTrack = latestRef.current.track
        if (!activeTrack || activeTrack.id !== dragTrackIdRef.current) return
        const coords = getCoordsFromClient(clientX, clientY)
        if (!coords) return
        handlePianoRollPointerMove(sessionRef.current, coords, buildEnv(activeTrack))
        latestRef.current.onRedraw?.()
      }

      const onWindowMouseMove = (e: globalThis.MouseEvent): void => {
        if (!isDraggingRef.current) return
        pointerClientRef.current = { x: e.clientX, y: e.clientY }
        syncPointerAtClient(e.clientX, e.clientY)
      }

      const onWindowBlur = (): void => {
        finishDrag()
      }

      const onWindowMouseUp = (): void => {
        finishDrag()
      }

      const onWindowKeyUp = (e: KeyboardEvent): void => {
        if (endTrigger.kind === 'key' && e.code === endTrigger.code) {
          finishDrag()
        }
      }

      const onScrollDuringDrag = (): void => {
        if (!isDraggingRef.current) return
        const pt = pointerClientRef.current
        if (!pt) return
        syncPointerAtClient(pt.x, pt.y)
      }

      const scrollEl = scrollRef.current
      window.addEventListener('mousemove', onWindowMouseMove)
      window.addEventListener('blur', onWindowBlur)
      if (endTrigger.kind === 'pointer') {
        window.addEventListener('mouseup', onWindowMouseUp)
      } else {
        window.addEventListener('keyup', onWindowKeyUp)
      }
      scrollEl?.addEventListener('scroll', onScrollDuringDrag, { passive: true })

      cleanupDragListenersRef.current = () => {
        window.removeEventListener('mousemove', onWindowMouseMove)
        window.removeEventListener('blur', onWindowBlur)
        if (endTrigger.kind === 'pointer') {
          window.removeEventListener('mouseup', onWindowMouseUp)
        } else {
          window.removeEventListener('keyup', onWindowKeyUp)
        }
        scrollEl?.removeEventListener('scroll', onScrollDuringDrag)
      }

      const tickAutoScroll = (): void => {
        if (!isDraggingRef.current) return
        const pt = pointerClientRef.current
        const canvas = canvasRef.current
        const container = scrollRef.current
        if (pt && canvas && container) {
          const rect = canvas.getBoundingClientRect()
          const viewX = pt.x - rect.left
          const viewY = pt.y - rect.top
          const { dx, dy } = computeEdgeAutoScrollDelta(viewX, viewY, rect.width, rect.height)
          if (dx !== 0 || dy !== 0) {
            const prevLeft = container.scrollLeft
            const prevTop = container.scrollTop
            container.scrollLeft = prevLeft + dx
            container.scrollTop = prevTop + dy
            if (container.scrollLeft !== prevLeft || container.scrollTop !== prevTop) {
              syncPointerAtClient(pt.x, pt.y)
            }
          }
        }
        autoScrollRafRef.current = requestAnimationFrame(tickAutoScroll)
      }

      autoScrollRafRef.current = requestAnimationFrame(tickAutoScroll)
    },
    [buildEnv, canvasRef, finishDrag, getCoordsFromClient, scrollRef, stopActiveDragTracking]
  )

  // Key-driven note placement and duration adjustment for trackpad ergonomics
  useEffect(() => {
    const onWindowKeyDown = (e: KeyboardEvent): void => {
      const state = projectStore.getState()
      const { noteInputMode, noteDrawKey } = state.settings
      if (noteInputMode !== 'key' || e.code !== noteDrawKey) return
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return
      if (state.viewMode !== 'edit' || state.settingsOpen || state.unsavedPrompt) return
      if (isTextInputTarget(e.target)) return

      const activeTrack = latestRef.current.track
      const hover = hoverClientRef.current
      const canvas = canvasRef.current
      if (!activeTrack || !hover || !canvas) return

      const rect = canvas.getBoundingClientRect()
      const coords = getCoordsFromClient(hover.x, hover.y)
      if (!coords || coords.viewX > rect.width || coords.viewY > rect.height) return

      const started = handlePianoRollKeyDrawStart(sessionRef.current, coords, buildEnv(activeTrack))
      if (!started) return

      e.preventDefault()
      latestRef.current.onRedraw?.()
      if (sessionRef.current.drag.kind !== 'none') {
        pointerClientRef.current = { x: hover.x, y: hover.y }
        startActiveDragTracking(activeTrack.id, { kind: 'key', code: noteDrawKey })
      }
    }

    window.addEventListener('keydown', onWindowKeyDown)
    return () => window.removeEventListener('keydown', onWindowKeyDown)
  }, [buildEnv, canvasRef, getCoordsFromClient, startActiveDragTracking])

  // Discard any in-progress drag if the active track changes mid-drag
  useEffect(() => {
    if (isDraggingRef.current && dragTrackIdRef.current !== (track?.id ?? null)) {
      stopActiveDragTracking()
      sessionRef.current = createInteractionSession()
    }
  }, [track?.id, stopActiveDragTracking])

  useEffect(() => {
    return () => {
      stopActiveDragTracking()
    }
  }, [stopActiveDragTracking])

  const onMouseMove = (e: MouseEvent<HTMLCanvasElement>): void => {
    hoverClientRef.current = { x: e.clientX, y: e.clientY }
  }

  const onMouseLeave = (): void => {
    hoverClientRef.current = null
  }

  const onMouseDown = (e: MouseEvent<HTMLCanvasElement>): void => {
    hoverClientRef.current = { x: e.clientX, y: e.clientY }
    if (!track) return
    const coords = getCoordsFromClient(e.clientX, e.clientY)
    if (!coords) return
    handlePianoRollPointerDown(
      sessionRef.current,
      coords,
      { button: e.button, shiftKey: e.shiftKey },
      buildEnv(track)
    )
    latestRef.current.onRedraw?.()
    if (sessionRef.current.drag.kind !== 'none') {
      pointerClientRef.current = { x: e.clientX, y: e.clientY }
      startActiveDragTracking(track.id, { kind: 'pointer' })
    }
  }

  return {
    sessionRef,
    onMouseDown,
    onMouseMove,
    onMouseLeave
  }
}
