import { useEffect, useRef, useState } from 'react'
import type { Project, VisualizerPack, VisualizerPreset } from '@core/types'
import {
  buildVisualizerEntryUrl,
  isSandboxToHostMessage,
  VISUALIZER_HOST_URL,
  type HostToSandboxMessage
} from '@visualizers/sandboxProtocol'
import type { ActiveRipple, VisualizerThemeColors } from '@visualizers/types'
import styles from './StageVisualizer.module.css'

export interface VisualizerSandboxError {
  phase: 'load' | 'render'
  message: string
}

export interface VisualizerFrameSnapshot {
  currentTick: number
  isPlaying: boolean
  waveform: Uint8Array<ArrayBuffer>
  frequency: Uint8Array<ArrayBuffer>
  ripples: readonly ActiveRipple[]
}

interface VisualizerSandboxFrameProps {
  pack: VisualizerPack
  reloadNonce: number
  project: Project
  preset: VisualizerPreset
  trackColors: readonly string[]
  theme: VisualizerThemeColors
  isPlaying?: boolean
  redrawNonce?: number
  getFrameSnapshot: (nowMs: number) => VisualizerFrameSnapshot
  onErrorChange?: (error: VisualizerSandboxError | null) => void
}

const SANDBOX_LOAD_TIMEOUT_MS = 5000
/** Keep pumping frames briefly after pausing so peak meters, trails, and ripples settle cleanly */
export const VISUALIZER_IDLE_SETTLE_MS = 2000

type SandboxStatus = 'loading' | 'ready' | 'error'

function postToSandbox(iframe: HTMLIFrameElement | null, message: HostToSandboxMessage): void {
  const win = iframe?.contentWindow
  if (!win) return
  // Sandboxed iframes without allow-same-origin have an opaque origin ('null'),
  // so '*' is required here; incoming messages are verified via event.source.
  win.postMessage(message, '*')
}

/**
 * Isolated visualizer iframe host.
 * Mount with `key={`${pack.meta.id}:${reloadNonce}`}` so switching or reloading a pack
 * cleanly disposes the previous sandbox instance.
 */
export function VisualizerSandboxFrame({
  pack,
  reloadNonce,
  project,
  preset,
  trackColors,
  theme,
  isPlaying = true,
  redrawNonce = 0,
  getFrameSnapshot,
  onErrorChange
}: VisualizerSandboxFrameProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null)
  const initializedRef = useRef(false)
  const statusRef = useRef<SandboxStatus>('loading')
  const [status, setStatus] = useState<SandboxStatus>('loading')
  const wasPlayingRef = useRef(isPlaying)
  const loopActiveRef = useRef(false)
  const singleRafRef = useRef<number | null>(null)

  const latestRef = useRef({
    pack,
    reloadNonce,
    project,
    preset,
    trackColors,
    theme,
    getFrameSnapshot,
    onErrorChange
  })
  latestRef.current = {
    pack,
    reloadNonce,
    project,
    preset,
    trackColors,
    theme,
    getFrameSnapshot,
    onErrorChange
  }

  const sendFrameRef = useRef((nowMs: number): void => {
    const snapshot = latestRef.current.getFrameSnapshot(nowMs)
    postToSandbox(iframeRef.current, {
      type: 'frame',
      nowMs,
      currentTick: snapshot.currentTick,
      isPlaying: snapshot.isPlaying,
      waveform: snapshot.waveform,
      frequency: snapshot.frequency,
      ripples: snapshot.ripples
    })
  })

  const scheduleSingleFrameRef = useRef((): void => {
    if (statusRef.current !== 'ready' || loopActiveRef.current || singleRafRef.current !== null) {
      return
    }
    singleRafRef.current = requestAnimationFrame((nowMs) => {
      singleRafRef.current = null
      if (statusRef.current === 'ready') {
        sendFrameRef.current(nowMs)
      }
    })
  })

  // Listen for ready / error messages from the sandbox iframe
  useEffect(() => {
    latestRef.current.onErrorChange?.(null)

    const onMessage = (event: MessageEvent): void => {
      if (event.source !== iframeRef.current?.contentWindow) return
      if (!isSandboxToHostMessage(event.data)) return
      if (event.data.packId !== latestRef.current.pack.meta.id) return

      if (event.data.type === 'ready') {
        statusRef.current = 'ready'
        setStatus('ready')
        latestRef.current.onErrorChange?.(null)
      } else if (event.data.type === 'error') {
        statusRef.current = 'error'
        setStatus('error')
        latestRef.current.onErrorChange?.({
          phase: event.data.phase,
          message: event.data.message
        })
      }
    }

    window.addEventListener('message', onMessage)
    return () => {
      window.removeEventListener('message', onMessage)
    }
  }, [])

  // Watchdog timeout only while loading so load/render errors are never overwritten
  useEffect(() => {
    if (status !== 'loading') return
    const timer = window.setTimeout(() => {
      if (statusRef.current === 'loading') {
        statusRef.current = 'error'
        setStatus('error')
        latestRef.current.onErrorChange?.({
          phase: 'load',
          message: 'ビジュアライザの読み込みがタイムアウトしました'
        })
      }
    }, SANDBOX_LOAD_TIMEOUT_MS)
    return () => window.clearTimeout(timer)
  }, [status])

  // Forward project updates without remounting the sandbox
  useEffect(() => {
    if (!initializedRef.current) return
    postToSandbox(iframeRef.current, { type: 'project', project })
    scheduleSingleFrameRef.current()
  }, [project])

  // Forward theme & preset updates without remounting the sandbox
  useEffect(() => {
    if (!initializedRef.current) return
    postToSandbox(iframeRef.current, { type: 'theme', preset, trackColors, theme })
    scheduleSingleFrameRef.current()
  }, [preset, trackColors, theme])

  // Redraw a single frame when an external idle trigger fires (e.g. seek/stop while paused)
  const prevRedrawNonceRef = useRef(redrawNonce)
  useEffect(() => {
    if (prevRedrawNonceRef.current === redrawNonce) return
    prevRedrawNonceRef.current = redrawNonce
    if (status === 'ready') {
      scheduleSingleFrameRef.current()
    }
  }, [redrawNonce, status])

  // Observe container resize and forward dimensions + DPR
  useEffect(() => {
    const iframe = iframeRef.current
    if (!iframe || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      if (!initializedRef.current) return
      const rect = iframe.getBoundingClientRect()
      postToSandbox(iframe, {
        type: 'resize',
        width: Math.max(1, rect.width),
        height: Math.max(1, rect.height),
        dpr: window.devicePixelRatio || 1
      })
      scheduleSingleFrameRef.current()
    })
    observer.observe(iframe)
    return () => observer.disconnect()
  }, [])

  // Pump continuous animation frames only while playing (plus a short settle window after pause);
  // when already idle, render a single initial frame and wait for state/resize/seek changes.
  useEffect(() => {
    if (status !== 'ready') {
      loopActiveRef.current = false
      return
    }

    if (singleRafRef.current !== null) {
      cancelAnimationFrame(singleRafRef.current)
      singleRafRef.current = null
    }

    if (isPlaying) {
      wasPlayingRef.current = true
      loopActiveRef.current = true
      let rafId = 0
      const tick = (nowMs: number): void => {
        sendFrameRef.current(nowMs)
        rafId = requestAnimationFrame(tick)
      }
      sendFrameRef.current(performance.now())
      rafId = requestAnimationFrame(tick)
      return () => {
        loopActiveRef.current = false
        cancelAnimationFrame(rafId)
      }
    }

    if (wasPlayingRef.current) {
      loopActiveRef.current = true
      let rafId = 0
      const settleDeadline = performance.now() + VISUALIZER_IDLE_SETTLE_MS
      const tickSettle = (nowMs: number): void => {
        sendFrameRef.current(nowMs)
        if (performance.now() < settleDeadline) {
          rafId = requestAnimationFrame(tickSettle)
        } else {
          loopActiveRef.current = false
          wasPlayingRef.current = false
        }
      }
      sendFrameRef.current(performance.now())
      rafId = requestAnimationFrame(tickSettle)
      return () => {
        loopActiveRef.current = false
        cancelAnimationFrame(rafId)
      }
    }

    loopActiveRef.current = false
    sendFrameRef.current(performance.now())
    return undefined
  }, [status, isPlaying])

  useEffect(() => {
    return () => {
      if (singleRafRef.current !== null) {
        cancelAnimationFrame(singleRafRef.current)
        singleRafRef.current = null
      }
    }
  }, [])

  const handleLoad = (): void => {
    const iframe = iframeRef.current
    if (!iframe) return
    const rect = iframe.getBoundingClientRect()
    const current = latestRef.current
    initializedRef.current = true
    postToSandbox(iframe, {
      type: 'init',
      packId: current.pack.meta.id,
      entryUrl: buildVisualizerEntryUrl(
        current.pack.meta.id,
        current.pack.entry,
        current.reloadNonce
      ),
      context: current.pack.context,
      project: current.project,
      preset: current.preset,
      trackColors: current.trackColors,
      theme: current.theme,
      width: Math.max(1, rect.width),
      height: Math.max(1, rect.height),
      dpr: window.devicePixelRatio || 1
    })
  }

  return (
    <iframe
      ref={iframeRef}
      src={VISUALIZER_HOST_URL}
      sandbox="allow-scripts"
      title={`Visualizer: ${pack.meta.name}`}
      className={styles.canvas}
      onLoad={handleLoad}
      data-testid="stage-canvas"
      data-visualizer-id={pack.meta.id}
      data-visualizer-ready={status === 'ready' ? 'true' : 'false'}
    />
  )
}
