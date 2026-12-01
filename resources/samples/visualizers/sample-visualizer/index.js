/**
 * Onkai サンプルビジュアライザ（Canvas 2D）
 *
 * - このファイルは隔離されたサンドボックス内で実行されます。
 * - 同じフォルダに配置した .js / .mjs は相対 import（例: import { fn } from './helper.js'）できます。
 * - Three.js 等の WebGL 3D ビジュアライザを作りたい場合は、pack.jsonc に `"context": "canvas"` を指定し、
 *   three.module.min.js を同じフォルダに同梱して `import * as THREE from './three.module.min.js'` としてください。
 */
export default {
  /**
   * 毎フレーム呼び出される描画関数
   *
   * @param {CanvasRenderingContext2D} ctx - 描画コンテキスト（"context": "canvas" の場合は HTMLCanvasElement）
   * @param {object} frame - width, height, dpr, nowMs, currentTick, isPlaying, project, trackColors, waveform, frequency, ripples, theme
   * @param {object} preset - background, waveColor, gridColor, noteOpacity, rippleScale, showWaveform
   * @param {object} api - PPQN, BEATS_PER_BAR, TICKS_PER_BAR, DRUM_LANES, getAudibleTrackIds, ticksToSeconds, pitchToVisualYRatio, drawRoundedRect
   */
  render(ctx, frame, preset, api) {
    const { width, height, currentTick, frequency, waveform, ripples, nowMs, trackColors } = frame

    // 1. 背景を塗りつぶす
    ctx.fillStyle = preset.background
    ctx.fillRect(0, 0, width, height)

    const cx = width / 2
    const cy = height / 2
    const baseRadius = Math.min(width, height) * 0.22

    // 2. 拍に合わせた控えめなリングパルス
    const beatPhase = (currentTick % api.PPQN) / api.PPQN
    const beatPulse = (1 - beatPhase) ** 2
    ctx.save()
    ctx.strokeStyle = preset.gridColor
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.arc(cx, cy, baseRadius + beatPulse * 14, 0, Math.PI * 2)
    ctx.stroke()
    ctx.restore()

    // 3. 周波数スペクトラムを放射状バーで描画
    if (frequency && frequency.length > 0) {
      const bars = 48
      const usableBins = Math.min(frequency.length, 160)
      const step = Math.max(1, Math.floor(usableBins / bars))
      ctx.save()
      ctx.lineCap = 'round'
      ctx.lineWidth = 3
      for (let i = 0; i < bars; i++) {
        const mag = frequency[i * step] / 255
        const angle = (i / bars) * Math.PI * 2 - Math.PI / 2
        const inner = baseRadius + 6
        const outer = inner + 8 + mag * Math.min(width, height) * 0.18
        ctx.strokeStyle = trackColors[i % trackColors.length] ?? preset.waveColor
        ctx.globalAlpha = 0.25 + mag * 0.75
        ctx.beginPath()
        ctx.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner)
        ctx.lineTo(cx + Math.cos(angle) * outer, cy + Math.sin(angle) * outer)
        ctx.stroke()
      }
      ctx.restore()
    }

    // 4. ノーツ発音時の波紋リング
    for (const ripple of ripples) {
      const age = (nowMs - ripple.createdAtMs) / 700
      if (age < 0 || age >= 1) continue
      const radius = baseRadius * (0.4 + age * 1.1 * preset.rippleScale)
      ctx.save()
      ctx.strokeStyle = ripple.color
      ctx.globalAlpha = (1 - age) * 0.45
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(cx, cy, radius, 0, Math.PI * 2)
      ctx.stroke()
      ctx.restore()
    }

    // 5. 中央のオシロスコープ波形
    if (preset.showWaveform && waveform.length > 0) {
      const waveW = baseRadius * 1.5
      const startX = cx - waveW / 2
      ctx.save()
      ctx.strokeStyle = preset.waveColor
      ctx.lineWidth = 2
      ctx.globalAlpha = 0.8
      ctx.beginPath()
      for (let i = 0; i < waveform.length; i++) {
        const x = startX + (i / (waveform.length - 1)) * waveW
        const y = cy + ((waveform[i] - 128) / 128) * 28
        if (i === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      ctx.stroke()
      ctx.restore()
    }
  }
}
