import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { resolveDrumLanes, resolveTrackMaxPitch } from '@core/drumKits'
import { getTrackTypeSpec, TRACK_TYPE_SPECS } from '@core/trackTypes'
import { ensureProjectVersions, getActiveVersion } from '@core/versions'
import { audioEngine } from '../audioContext'
import { projectStore, useProjectStore } from '../store/useProjectStore'
import { readThemeTokens, type ThemeTokens } from '../themeTokens'
import {
  clampPxPerBeat,
  computeAnchoredScrollLeft,
  computePinchZoomPxPerBeat,
  computePlayheadFollowStep,
  computeScrollLeftForTick,
  createPianoRollMetrics,
  hasManualHorizontalScroll,
  SYNTH_MAX_PITCH,
  SYNTH_ROW_HEIGHT,
  ZOOM_BUTTON_STEP
} from './pianoRoll/pianoRollGeometry'
import { PIANO_ROLL_TOOLS } from './pianoRoll/pianoRollInteraction'
import { renderPianoRollFrame } from './pianoRoll/pianoRollRenderer'
import {
  clearPianoRollTextureCaches,
  EMPTY_PIANO_ROLL_TEXTURES,
  loadPianoRollTextures,
  type PianoRollTextureSet
} from './pianoRoll/pianoRollTextures'
import { usePianoRollInteraction } from './pianoRoll/usePianoRollInteraction'
import styles from './PianoRoll.module.css'

export function PianoRoll() {
  const project = useProjectStore((s) => s.project)
  const currentFilePath = useProjectStore((s) => s.currentFilePath)
  const selectedTrackId = useProjectStore((s) => s.selectedTrackId)
  const selectedNoteIds = useProjectStore((s) => s.selectedNoteIds)
  const gridDivision = useProjectStore((s) => s.gridDivision)
  const toolMode = useProjectStore((s) => s.pianoRollToolMode)
  const setToolMode = useProjectStore((s) => s.setPianoRollToolMode)
  const pxPerBeat = useProjectStore((s) => s.pxPerBeat)
  const setPxPerBeat = useProjectStore((s) => s.setPxPerBeat)
  const setVersionsModalOpen = useProjectStore((s) => s.setVersionsModalOpen)
  const setCreateVersionModalOpen = useProjectStore((s) => s.setCreateVersionModalOpen)
  const setHintsModalOpen = useProjectStore((s) => s.setHintsModalOpen)
  const activeThemePackIds = useProjectStore((s) => s.mergedTheme.activeThemePackIds)
  const mergedThemeTextures = useProjectStore((s) => s.mergedTheme.textures)
  const isPlaying = useProjectStore((s) => s.isPlaying)
  const instruments = useProjectStore((s) => s.mergedSounds.instruments)
  const undo = useProjectStore((s) => s.undo)
  const redo = useProjectStore((s) => s.redo)
  const canUndoFlag = useProjectStore((s) => s.history.past.length > 0)
  const canRedoFlag = useProjectStore((s) => s.history.future.length > 0)

  const [viewport, setViewport] = useState({ width: 960, height: 600 })

  const scrollRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const themeRef = useRef<ThemeTokens>(readThemeTokens())
  const texturesRef = useRef<PianoRollTextureSet>(EMPTY_PIANO_ROLL_TEXTURES)
  const pendingScrollLeftRef = useRef<number | null>(null)
  const followPlayheadRef = useRef(isPlaying)
  const lastFollowScrollLeftRef = useRef<number | null>(null)
  const rafIdRef = useRef<number | null>(null)
  const isPlayingRef = useRef(isPlaying)
  isPlayingRef.current = isPlaying
  const drawFrameRef = useRef<() => void>(() => {})

  const scheduleDraw = useCallback((): void => {
    if (isPlayingRef.current || rafIdRef.current !== null) return
    rafIdRef.current = requestAnimationFrame(() => {
      rafIdRef.current = null
      drawFrameRef.current()
    })
  }, [])

  const normalizedVersions = useMemo(() => ensureProjectVersions(project), [project])
  const activeVersion = useMemo(() => getActiveVersion(normalizedVersions), [normalizedVersions])
  const versionCount = normalizedVersions.versions.length

  const track = project.tracks.find((t) => t.id === selectedTrackId) ?? project.tracks[0]
  const trackSpec = track ? getTrackTypeSpec(track.type) : TRACK_TYPE_SPECS.synth
  const isDrum = trackSpec.usesDrumLanes
  const trackInstrument = useMemo(
    () => (track ? instruments.find((i) => i.id === track.instrumentId) : undefined),
    [instruments, track]
  )
  const drumLanes = useMemo(
    () => (isDrum ? resolveDrumLanes(trackInstrument) : undefined),
    [isDrum, trackInstrument]
  )
  const drumLaneCount = useMemo(() => {
    if (!isDrum || !track) return undefined
    return resolveTrackMaxPitch(track, instruments, { extendForMissingInstrumentNotes: true }) + 1
  }, [isDrum, track, instruments])

  const metrics = useMemo(
    () => createPianoRollMetrics(Boolean(isDrum), project.bars, pxPerBeat, drumLaneCount),
    [isDrum, project.bars, pxPerBeat, drumLaneCount]
  )

  const interaction = usePianoRollInteraction({
    scrollRef,
    canvasRef,
    track,
    metrics,
    onRedraw: scheduleDraw
  })

  // Apply anchored horizontal scroll immediately after zoom layout updates
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-apply pending scroll offset whenever horizontal zoom changes
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el || pendingScrollLeftRef.current === null) return
    lastFollowScrollLeftRef.current = null
    el.scrollLeft = pendingScrollLeftRef.current
    pendingScrollLeftRef.current = null
    projectStore.getState().setPianoRollScroll({ left: el.scrollLeft, top: el.scrollTop })
  }, [pxPerBeat])

  // Clear expected scroll position when timeline width changes so browser clamping is not treated as manual scroll
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset expected follow scroll when content width changes
  useLayoutEffect(() => {
    lastFollowScrollLeftRef.current = null
  }, [metrics.contentWidth])

  // Observe visible viewport size so Canvas never grows with bar count
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const updateSize = (): void => {
      const w = Math.max(1, el.clientWidth)
      const h = Math.max(1, el.clientHeight)
      lastFollowScrollLeftRef.current = null
      setViewport((prev) =>
        prev.width === w && prev.height === h ? prev : { width: w, height: h }
      )
    }
    updateSize()
    const observer = new ResizeObserver(updateSize)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // Persist scroll position across Stage Mode transitions without triggering React re-renders.
  // Avoid reading scroll offsets in cleanup because React 19 runs passive effect cleanups after
  // DOM detach, when detached elements report 0.
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const onScroll = (): void => {
      if (
        isPlayingRef.current &&
        followPlayheadRef.current &&
        lastFollowScrollLeftRef.current !== null &&
        hasManualHorizontalScroll(el.scrollLeft, lastFollowScrollLeftRef.current)
      ) {
        followPlayheadRef.current = false
        lastFollowScrollLeftRef.current = null
      }
      projectStore.getState().setPianoRollScroll({ left: el.scrollLeft, top: el.scrollTop })
      scheduleDraw()
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      el.removeEventListener('scroll', onScroll)
    }
  }, [scheduleDraw])

  // Trackpad pinch-in / pinch-out horizontal zoom anchored at pointer X
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const onWheel = (e: WheelEvent): void => {
      if (!e.ctrlKey) return
      e.preventDefault()
      const oldPxPerBeat = projectStore.getState().pxPerBeat
      const newPxPerBeat = computePinchZoomPxPerBeat(oldPxPerBeat, e.deltaY)
      if (newPxPerBeat === oldPxPerBeat) return
      const rect = el.getBoundingClientRect()
      pendingScrollLeftRef.current = computeAnchoredScrollLeft({
        anchorViewX: e.clientX - rect.left,
        currentScrollLeft: el.scrollLeft,
        oldPxPerBeat,
        newPxPerBeat
      })
      setPxPerBeat(newPxPerBeat)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [setPxPerBeat])

  // Refresh cached CSS theme tokens only when active theme packs change
  // biome-ignore lint/correctness/useExhaustiveDependencies: activeThemePackIds triggers reading updated CSS custom properties
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      themeRef.current = readThemeTokens()
      scheduleDraw()
    })
    return () => cancelAnimationFrame(raf)
  }, [activeThemePackIds, scheduleDraw])

  // Load Piano Roll image textures whenever merged theme textures change
  useEffect(() => {
    clearPianoRollTextureCaches()
    return loadPianoRollTextures(mergedThemeTextures, (next) => {
      texturesRef.current = next
      scheduleDraw()
    })
  }, [mergedThemeTextures, scheduleDraw])

  // Redraw playhead when seeked or stopped while paused
  useEffect(() => {
    return audioEngine.onSeek(() => {
      scheduleDraw()
    })
  }, [scheduleDraw])

  // Redraw canvas labels when custom theme @font-face finishes loading
  useEffect(() => {
    const fonts = document.fonts
    if (!fonts || typeof fonts.addEventListener !== 'function') return
    const onFontsLoaded = (): void => {
      scheduleDraw()
    }
    fonts.addEventListener('loadingdone', onFontsLoaded)
    return () => {
      fonts.removeEventListener('loadingdone', onFontsLoaded)
    }
  }, [scheduleDraw])

  // Restore saved scroll position (aligning horizontally to playhead when returning from Stage),
  // or center synth scroll around C4 on first visit to a track
  // biome-ignore lint/correctness/useExhaustiveDependencies: restore or initialize scroll position when switching track or project
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    lastFollowScrollLeftRef.current = null
    const state = projectStore.getState()
    if (state.pendingScrollToPlayhead) {
      state.consumeScrollToPlayhead()
      el.scrollLeft = computeScrollLeftForTick({
        tick: audioEngine.getCurrentTick(),
        pxPerTick: metrics.pxPerTick,
        viewWidth: el.clientWidth,
        contentWidth: metrics.contentWidth
      })
    } else {
      el.scrollLeft = state.pianoRollScroll.left
    }

    if (state.pianoRollScroll.top !== null) {
      el.scrollTop = state.pianoRollScroll.top
    } else if (!isDrum) {
      const c4Row = SYNTH_MAX_PITCH - 60
      el.scrollTop = Math.max(0, c4Row * SYNTH_ROW_HEIGHT - el.clientHeight * 0.45)
    } else {
      el.scrollTop = 0
    }
    projectStore.getState().setPianoRollScroll({ left: el.scrollLeft, top: el.scrollTop })
  }, [selectedTrackId, isDrum, currentFilePath, project.activeVersionId])

  // Re-enable continuous playhead follow whenever playback starts
  useEffect(() => {
    if (isPlaying) {
      followPlayheadRef.current = true
    }
    lastFollowScrollLeftRef.current = null
  }, [isPlaying])

  // On-demand rendering when idle; continuous rAF loop only while playing
  useEffect(() => {
    const drawFrame = (): void => {
      const canvas = canvasRef.current
      const scrollEl = scrollRef.current
      if (!canvas || !scrollEl || !track) return

      const dpr = window.devicePixelRatio || 1
      const targetW = Math.floor(viewport.width * dpr)
      const targetH = Math.floor(viewport.height * dpr)
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW
        canvas.height = targetH
      }

      const ctx = canvas.getContext('2d', { alpha: false })
      if (!ctx) return

      const session = interaction.sessionRef.current
      const playheadTick = audioEngine.getCurrentTick()
      const playing = audioEngine.getIsPlaying()

      if (playing && followPlayheadRef.current) {
        const followStep = computePlayheadFollowStep({
          isFollowing: followPlayheadRef.current,
          isDragging: session.drag.kind !== 'none',
          currentScrollLeft: scrollEl.scrollLeft,
          lastFollowScrollLeft: lastFollowScrollLeftRef.current,
          tick: playheadTick,
          pxPerTick: metrics.pxPerTick,
          viewWidth: viewport.width,
          contentWidth: metrics.contentWidth
        })
        followPlayheadRef.current = followStep.isFollowing
        if (followStep.nextScrollLeft !== null) {
          if (scrollEl.scrollLeft !== followStep.nextScrollLeft) {
            scrollEl.scrollLeft = followStep.nextScrollLeft
          }
          lastFollowScrollLeftRef.current = scrollEl.scrollLeft
        } else {
          lastFollowScrollLeftRef.current = null
        }
      }

      ctx.save()
      ctx.scale(dpr, dpr)
      renderPianoRollFrame({
        ctx,
        viewW: viewport.width,
        viewH: viewport.height,
        scrollLeft: scrollEl.scrollLeft,
        scrollTop: scrollEl.scrollTop,
        metrics,
        project,
        track,
        notesToDraw: session.previewNotes ?? track.notes,
        selectedNoteIds,
        gridDivision,
        playheadTick,
        isPlaying: playing,
        marquee: session.marquee,
        theme: themeRef.current,
        textures: texturesRef.current,
        onSpritePromoted: scheduleDraw,
        drumLanes
      })
      ctx.restore()
    }

    drawFrameRef.current = drawFrame

    if (!isPlaying) {
      scheduleDraw()
      return
    }

    let playRafId = 0
    const tickPlay = (): void => {
      drawFrame()
      playRafId = requestAnimationFrame(tickPlay)
    }
    playRafId = requestAnimationFrame(tickPlay)
    return () => cancelAnimationFrame(playRafId)
  }, [
    project,
    track,
    selectedNoteIds,
    gridDivision,
    viewport,
    metrics,
    drumLanes,
    isPlaying,
    interaction.sessionRef,
    scheduleDraw
  ])

  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current)
        rafIdRef.current = null
      }
    }
  }, [])

  const zoomByStep = (delta: number): void => {
    const newPxPerBeat = clampPxPerBeat(pxPerBeat + delta)
    if (newPxPerBeat === pxPerBeat) return
    const el = scrollRef.current
    if (el) {
      pendingScrollLeftRef.current = computeAnchoredScrollLeft({
        anchorViewX: el.clientWidth / 2,
        currentScrollLeft: el.scrollLeft,
        oldPxPerBeat: pxPerBeat,
        newPxPerBeat
      })
    }
    setPxPerBeat(newPxPerBeat)
  }

  return (
    <section className={styles.wrapper} data-testid="piano-roll">
      <div className={styles.scrollArea} ref={scrollRef}>
        <div
          className={styles.spacer}
          style={{ width: metrics.contentWidth, height: metrics.contentHeight }}
        >
          <canvas
            ref={canvasRef}
            style={{ width: viewport.width, height: viewport.height }}
            className={`${styles.canvas} ${toolMode === 'select' ? styles.canvasSelect : ''}`}
            onMouseDown={interaction.onMouseDown}
            onMouseEnter={interaction.onMouseMove}
            onMouseMove={interaction.onMouseMove}
            onMouseLeave={interaction.onMouseLeave}
            onContextMenu={(e) => e.preventDefault()}
            data-testid="piano-roll-canvas"
          />
        </div>
      </div>

      <div className={styles.footer} data-ui-part="panel">
        <div className={styles.footerGroup}>
          {PIANO_ROLL_TOOLS.map((tool) => (
            <button
              key={tool.id}
              type="button"
              className={`${styles.toolBtn} ${toolMode === tool.id ? styles.toolBtnActive : ''}`}
              onClick={() => setToolMode(tool.id)}
              data-ui-active={toolMode === tool.id ? 'true' : undefined}
              data-testid={tool.testId}
            >
              {tool.label}
            </button>
          ))}
          <button
            type="button"
            className={styles.toolBtn}
            onClick={undo}
            disabled={!canUndoFlag}
            data-testid="undo-btn"
          >
            元に戻す
          </button>
          <button
            type="button"
            className={styles.toolBtn}
            onClick={redo}
            disabled={!canRedoFlag}
            data-testid="redo-btn"
          >
            やり直し
          </button>
        </div>

        <div className={styles.versionGroup} data-testid="footer-version-controls">
          <button
            type="button"
            className={`${styles.toolBtn} ${styles.versionBtn}`}
            onClick={() => setVersionsModalOpen(true)}
            title="バージョン一覧を開く（試聴・切り替え・管理）"
            data-testid="version-list-open-btn"
          >
            <span className={styles.versionBtnName}>{activeVersion.name}</span>
            {versionCount > 1 && <span className={styles.versionCount}>{versionCount}</span>}
          </button>
          <button
            type="button"
            className={styles.toolBtn}
            onClick={() => setCreateVersionModalOpen(true)}
            title="現在のバージョンを複製して新しいバージョンを作成"
            data-testid="version-create-open-btn"
          >
            ＋ 新規バージョン
          </button>
        </div>

        <div className={styles.footerGroup}>
          <button
            type="button"
            className={styles.toolBtn}
            onClick={() => zoomByStep(-ZOOM_BUTTON_STEP)}
            title="縮小（ピンチイン）"
            data-testid="zoom-out-btn"
          >
            -
          </button>
          <button
            type="button"
            className={styles.toolBtn}
            onClick={() => zoomByStep(ZOOM_BUTTON_STEP)}
            title="拡大（ピンチアウト）"
            data-testid="zoom-in-btn"
          >
            +
          </button>
          <button
            type="button"
            className={`${styles.toolBtn} ${styles.hintBtn}`}
            onClick={() => setHintsModalOpen(true)}
            title="操作ヒント・ショートカット"
            aria-label="操作ヒント・ショートカット"
            data-testid="hints-open-btn"
          >
            ?
          </button>
        </div>
      </div>
    </section>
  )
}
