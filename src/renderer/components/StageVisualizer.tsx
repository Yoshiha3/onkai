import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { resolveTrackMaxPitch } from '@core/drumKits'
import { getTrackTypeSpec } from '@core/trackTypes'
import { resolveVisualizerPack, resolveVisualizerThemeIssues } from '@packs/packMerger'
import { pitchToVisualYRatio } from '@visualizers/canvasUtils'
import type { ActiveRipple, VisualizerThemeColors } from '@visualizers/types'
import { stopPlayback, togglePlayPause } from '../actions'
import { audioEngine } from '../audioContext'
import { useProjectStore } from '../store/useProjectStore'
import { readTrackPalette, readVisualizerThemeColors } from '../themeTokens'
import styles from './StageVisualizer.module.css'
import {
  VisualizerSandboxFrame,
  type VisualizerFrameSnapshot,
  type VisualizerSandboxError
} from './VisualizerSandboxFrame'

export function StageVisualizer() {
  const project = useProjectStore((s) => s.project)
  const isPlaying = useProjectStore((s) => s.isPlaying)
  const setViewMode = useProjectStore((s) => s.setViewMode)
  const setSettingsOpen = useProjectStore((s) => s.setSettingsOpen)
  const visualizerRendererId = useProjectStore((s) => s.settings.visualizerRendererId)
  const activeThemePackIds = useProjectStore((s) => s.settings.activeThemePackIds)
  const availableThemePacks = useProjectStore((s) => s.availableThemePacks)
  const availableVisualizerPacks = useProjectStore((s) => s.availableVisualizerPacks)
  const visualizerReloadNonce = useProjectStore((s) => s.visualizerReloadNonce)
  const reloadVisualizerPacks = useProjectStore((s) => s.reloadVisualizerPacks)
  const preset = useProjectStore((s) => s.mergedTheme.visualizer)
  const mergedThemeTokens = useProjectStore((s) => s.mergedTheme.tokens)
  const mergedThemePackIds = useProjectStore((s) => s.mergedTheme.activeThemePackIds)
  const instruments = useProjectStore((s) => s.mergedSounds.instruments)

  const activePack = resolveVisualizerPack(availableVisualizerPacks, visualizerRendererId)
  const themeIssues = resolveVisualizerThemeIssues(
    activePack?.requiredThemePackIds,
    availableThemePacks,
    activeThemePackIds
  )

  const [palette, setPalette] = useState<string[]>(() => readTrackPalette())
  const [themeColors, setThemeColors] = useState<VisualizerThemeColors>(() =>
    readVisualizerThemeColors()
  )
  const [sandboxError, setSandboxError] = useState<VisualizerSandboxError | null>(null)
  const [redrawNonce, setRedrawNonce] = useState(0)

  const paletteRef = useRef<string[]>(palette)
  paletteRef.current = palette
  const ripplesRef = useRef<ActiveRipple[]>([])
  const waveformRef = useRef<Uint8Array<ArrayBuffer>>(new Uint8Array(new ArrayBuffer(512)))
  const frequencyRef = useRef<Uint8Array<ArrayBuffer>>(new Uint8Array(new ArrayBuffer(512)))

  // Redraw stage canvas when seeked or stopped while paused
  useEffect(() => {
    return audioEngine.onSeek(() => {
      setRedrawNonce((n) => n + 1)
    })
  }, [])

  // Read updated CSS custom properties after active theme packs change
  // biome-ignore lint/correctness/useExhaustiveDependencies: mergedThemePackIds triggers reading updated CSS custom properties
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      const nextPalette = readTrackPalette()
      paletteRef.current = nextPalette
      setPalette(nextPalette)
      setThemeColors(readVisualizerThemeColors())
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
        isDrum && track ? resolveTrackMaxPitch(track, instruments) + 1 : undefined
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

  const resolvedTheme = useMemo<VisualizerThemeColors>(
    () => ({ ...themeColors, tokens: mergedThemeTokens }),
    [themeColors, mergedThemeTokens]
  )

  const getFrameSnapshot = useCallback((nowMs: number): VisualizerFrameSnapshot => {
    if (!audioEngine.getWaveformData(waveformRef.current)) {
      waveformRef.current.fill(128)
    }
    if (!audioEngine.getFrequencyData(frequencyRef.current)) {
      frequencyRef.current.fill(0)
    }
    ripplesRef.current = ripplesRef.current.filter((r) => nowMs - r.createdAtMs < 750)
    return {
      currentTick: audioEngine.getCurrentTick(),
      isPlaying: audioEngine.getIsPlaying(),
      waveform: waveformRef.current,
      frequency: frequencyRef.current,
      ripples: ripplesRef.current
    }
  }, [])

  return (
    <div
      className={styles.stage}
      style={preset.background ? { backgroundColor: preset.background } : undefined}
      data-testid="stage-visualizer"
    >
      {activePack ? (
        <VisualizerSandboxFrame
          key={`${activePack.meta.id}:${visualizerReloadNonce}`}
          pack={activePack}
          reloadNonce={visualizerReloadNonce}
          project={project}
          preset={preset}
          trackColors={palette}
          theme={resolvedTheme}
          isPlaying={isPlaying}
          redrawNonce={redrawNonce}
          getFrameSnapshot={getFrameSnapshot}
          onErrorChange={setSandboxError}
        />
      ) : (
        <div className={styles.emptyState}>利用可能なビジュアライザパックがありません。</div>
      )}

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

      {sandboxError ? (
        <div className={styles.themeWarning} role="alert" data-testid="stage-visualizer-error">
          <span>
            ビジュアライザの{sandboxError.phase === 'load' ? '読み込み' : '描画'}
            中にエラーが発生しました: {sandboxError.message}
          </span>
          <button type="button" onClick={() => void reloadVisualizerPacks()}>
            再読み込み
          </button>
          <button type="button" onClick={() => setSettingsOpen(true, 'visualizer')}>
            設定を開く
          </button>
        </div>
      ) : (
        themeIssues.length > 0 && (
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
            <button type="button" onClick={() => setSettingsOpen(true, 'visualizer')}>
              設定を開く
            </button>
          </div>
        )
      )}
    </div>
  )
}
