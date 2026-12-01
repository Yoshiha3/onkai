import { useEffect, useRef } from 'react'
import { resolveDrumLanes } from '@core/drumKits'
import { getTrackTypeSpec } from '@core/trackTypes'
import { resolveVisualizerThemeIssues } from '@packs/packMerger'
import { pitchToVisualYRatio } from '@visualizers/canvasUtils'
import { defaultVisualizerRegistry } from '@visualizers/VisualizerRegistry'
import type { ActiveRipple, VisualizerThemeColors } from '@visualizers/types'
import { stopPlayback, togglePlayPause } from '../actions'
import { audioEngine } from '../audioContext'
import { useProjectStore } from '../store/useProjectStore'
import { readTrackPalette, readVisualizerThemeColors } from '../themeTokens'
import styles from './StageVisualizer.module.css'

export function StageVisualizer() {
  const project = useProjectStore((s) => s.project)
  const isPlaying = useProjectStore((s) => s.isPlaying)
  const setViewMode = useProjectStore((s) => s.setViewMode)
  const setSettingsOpen = useProjectStore((s) => s.setSettingsOpen)
  const visualizerRendererId = useProjectStore((s) => s.settings.visualizerRendererId)
  const activeThemePackIds = useProjectStore((s) => s.settings.activeThemePackIds)
  const availableThemePacks = useProjectStore((s) => s.availableThemePacks)
  const preset = useProjectStore((s) => s.mergedTheme.visualizer)
  const mergedThemeTokens = useProjectStore((s) => s.mergedTheme.tokens)
  const mergedThemePackIds = useProjectStore((s) => s.mergedTheme.activeThemePackIds)
  const instruments = useProjectStore((s) => s.mergedSounds.instruments)

  const activeRenderer = defaultVisualizerRegistry.get(visualizerRendererId)
  const themeIssues = resolveVisualizerThemeIssues(
    activeRenderer.requiredThemePackIds,
    availableThemePacks,
    activeThemePackIds
  )

  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const ripplesRef = useRef<ActiveRipple[]>([])
  const waveformRef = useRef<Uint8Array<ArrayBuffer>>(new Uint8Array(new ArrayBuffer(512)))
  const frequencyRef = useRef<Uint8Array<ArrayBuffer>>(new Uint8Array(new ArrayBuffer(512)))
  const paletteRef = useRef<string[]>(readTrackPalette())
  const themeColorsRef = useRef<VisualizerThemeColors>(readVisualizerThemeColors())

  // Cache track colors and theme tokens whenever active theme packs change
  // biome-ignore lint/correctness/useExhaustiveDependencies: mergedThemePackIds triggers reading updated CSS custom properties
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      paletteRef.current = readTrackPalette()
      themeColorsRef.current = readVisualizerThemeColors()
    })
    return () => cancelAnimationFrame(raf)
  }, [mergedThemePackIds])

  // Spawn calm visual ripples whenever a note triggers
  useEffect(() => {
    const unsubscribe = audioEngine.onNoteTrigger((evt) => {
      const colors = paletteRef.current
      const track = project.tracks.find((t) => t.id === evt.trackId)
      const isDrum = track ? getTrackTypeSpec(track.type).usesDrumLanes : false
      const drumLaneCount =
        isDrum && track
          ? resolveDrumLanes(instruments.find((i) => i.id === track.instrumentId)).length
          : undefined
      const yRatio = pitchToVisualYRatio(evt.note.pitch, isDrum, drumLaneCount)

      ripplesRef.current.push({
        xRatio: 0.28,
        yRatio,
        color: colors[evt.colorIndex % colors.length],
        createdAtMs: performance.now(),
        strength: 0.7 + evt.note.velocity * 0.5
      })
      if (ripplesRef.current.length > 48) {
        ripplesRef.current.shift()
      }
    })
    return unsubscribe
  }, [project.tracks, instruments])

  useEffect(() => {
    let rafId = 0
    const renderer = activeRenderer

    const draw = (nowMs: number): void => {
      const canvas = canvasRef.current
      if (canvas) {
        const rect = canvas.getBoundingClientRect()
        const dpr = window.devicePixelRatio || 1
        const w = Math.max(1, Math.floor(rect.width * dpr))
        const h = Math.max(1, Math.floor(rect.height * dpr))
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w
          canvas.height = h
        }
        const ctx = canvas.getContext('2d')
        if (ctx) {
          ctx.save()
          ctx.scale(dpr, dpr)

          if (!audioEngine.getWaveformData(waveformRef.current)) {
            waveformRef.current.fill(128)
          }
          if (!audioEngine.getFrequencyData(frequencyRef.current)) {
            frequencyRef.current.fill(0)
          }
          ripplesRef.current = ripplesRef.current.filter((r) => nowMs - r.createdAtMs < 750)

          renderer.render(
            ctx,
            {
              width: rect.width,
              height: rect.height,
              nowMs,
              currentTick: audioEngine.getCurrentTick(),
              isPlaying: audioEngine.getIsPlaying(),
              project,
              trackColors: paletteRef.current,
              waveform: waveformRef.current,
              frequency: frequencyRef.current,
              ripples: ripplesRef.current,
              theme: { ...themeColorsRef.current, tokens: mergedThemeTokens }
            },
            preset
          )
          ctx.restore()
        }
      }
      rafId = requestAnimationFrame(draw)
    }

    rafId = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(rafId)
  }, [project, preset, activeRenderer, mergedThemeTokens])

  return (
    <div className={styles.stage} data-testid="stage-visualizer">
      <canvas ref={canvasRef} className={styles.canvas} data-testid="stage-canvas" />
      <div className={styles.hud}>
        <div className={styles.hudLeft}>
          <span className={styles.title}>{project.title}</span>
          <span className={styles.meta}>{project.bpm} BPM</span>
        </div>
        <div className={styles.hudRight}>
          <button
            type="button"
            className={styles.playBtn}
            onClick={togglePlayPause}
            data-testid="stage-play-btn"
          >
            {isPlaying ? '一時停止' : '再生'}
          </button>
          <button
            type="button"
            onClick={stopPlayback}
            title="停止して先頭に戻る"
            data-testid="stage-stop-btn"
          >
            停止
          </button>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            data-testid="stage-settings-btn"
          >
            設定
          </button>
          <button type="button" onClick={() => setViewMode('edit')} data-testid="exit-stage-btn">
            編集に戻る
          </button>
        </div>
      </div>
      {themeIssues.length > 0 && (
        <div
          className={styles.themeWarning}
          role="alert"
          data-testid="stage-visualizer-theme-warning"
        >
          <span>
            対応するテーマパック（
            {themeIssues.map((i) => i.packName ?? i.packId).join('、')}
            ）が有効でないため、意図した通りに描画されない場合があります。
          </span>
          <button type="button" onClick={() => setSettingsOpen(true)}>
            設定を開く
          </button>
        </div>
      )}
    </div>
  )
}
