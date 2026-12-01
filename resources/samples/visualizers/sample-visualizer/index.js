/**
 * Onkai サンプルビジュアライザ（Falling Piano Roll / Canvas 2D）
 *
 * - 上から降ってくるノーツと下部のピアノ鍵盤のみを画面全体に表示します。
 * - このファイルは隔離されたサンドボックス内で実行されます。
 * - 同じフォルダに配置した .js / .mjs は相対 import（例: import { fn } from './helper.js'）できます。
 * - Three.js 等の WebGL 3D ビジュアライザを作りたい場合は、pack.jsonc に `"context": "canvas"` を指定し、
 *   three.module.min.js を同じフォルダに同梱して `import * as THREE from './three.module.min.js'` としてください。
 */

const BLACK_KEY_PCS = new Set([1, 3, 6, 8, 10])
const SYNTH_MIN_PITCH = 24 // C1
const SYNTH_MAX_PITCH = 96 // C7

// 好みに合わせて調整できる基本パラメータ
const VISIBLE_BARS = 2 // 画面に先読み表示する小節数
const HUD_TOP_OFFSET = 56 // 上部 HUD 用の余白（px）
const SIDE_PADDING = 20 // 左右・下の余白（px）

function isBlackKey(pitch) {
  return BLACK_KEY_PCS.has(((pitch % 12) + 12) % 12)
}

function isDarkHexColor(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec((hex ?? '').trim())
  if (!m) return false
  const n = Number.parseInt(m[1], 16)
  const r = (n >> 16) & 0xff
  const g = (n >> 8) & 0xff
  const b = n & 0xff
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 128
}

function isNoteActiveAtTick(note, tick) {
  return note.startTick <= tick && note.startTick + note.durationTick > tick
}

function computeKeyboardRange(project, audibleIds) {
  let low = Infinity
  let high = -Infinity

  for (const track of project.tracks) {
    if (!audibleIds.has(track.id) || track.type === 'drum') continue
    for (const note of track.notes) {
      if (note.pitch < low) low = note.pitch
      if (note.pitch > high) high = note.pitch
    }
  }

  if (!Number.isFinite(low) || !Number.isFinite(high)) {
    return { minPitch: 48, maxPitch: 84 } // デフォルト: C3〜C6（3オクターブ）
  }

  let minPitch = Math.max(SYNTH_MIN_PITCH, Math.floor(low / 12) * 12)
  let maxPitch = Math.min(SYNTH_MAX_PITCH, Math.ceil((high + 1) / 12) * 12)

  // 鍵盤が広すぎないよう最低 3 オクターブを確保
  while (maxPitch - minPitch < 36) {
    if (maxPitch + 12 <= SYNTH_MAX_PITCH) {
      maxPitch += 12
    } else if (minPitch - 12 >= SYNTH_MIN_PITCH) {
      minPitch -= 12
    } else {
      break
    }
  }

  return { minPitch, maxPitch }
}

function buildKeyboardLayout(minPitch, maxPitch, x, width) {
  let whiteCount = 0
  for (let p = minPitch; p <= maxPitch; p++) {
    if (!isBlackKey(p)) whiteCount++
  }
  const whiteKeyWidth = width / Math.max(1, whiteCount)
  const blackKeyWidth = whiteKeyWidth * 0.62

  const slots = new Map()
  const orderedWhite = []
  const orderedBlack = []

  let whiteIndex = 0
  for (let p = minPitch; p <= maxPitch; p++) {
    if (!isBlackKey(p)) {
      const slot = { pitch: p, x: x + whiteIndex * whiteKeyWidth, w: whiteKeyWidth, isBlack: false }
      slots.set(p, slot)
      orderedWhite.push(slot)
      whiteIndex++
    } else {
      const slot = {
        pitch: p,
        x: x + whiteIndex * whiteKeyWidth - blackKeyWidth / 2,
        w: blackKeyWidth,
        isBlack: true
      }
      slots.set(p, slot)
      orderedBlack.push(slot)
    }
  }

  return { whiteKeyWidth, slots, orderedWhite, orderedBlack }
}

export default {
  /**
   * 毎フレーム呼び出される描画関数
   *
   * @param {CanvasRenderingContext2D} ctx
   * @param {object} frame - width, height, dpr, nowMs, currentTick, isPlaying, project, trackColors, waveform, frequency, ripples, theme
   * @param {object} preset - background, waveColor, gridColor, noteOpacity, rippleScale, showWaveform
   * @param {object} api - PPQN, BEATS_PER_BAR, TICKS_PER_BAR, DRUM_LANES, getAudibleTrackIds, ticksToSeconds, pitchToVisualYRatio, drawRoundedRect
   */
  render(ctx, frame, preset, api) {
    const { width, height, currentTick, project, trackColors } = frame
    const theme = frame.theme ?? {
      surface: '#ffffff',
      surfaceAlt: '#f1f3f7',
      border: '#e2e6ed',
      textPrimary: '#1e2430',
      textMuted: '#8c96a8',
      accent: preset.waveColor,
      fontMono: 'ui-monospace, SFMono-Regular, Menlo, monospace'
    }

    const totalTicks = Math.max(api.TICKS_PER_BAR, project.bars * api.TICKS_PER_BAR)
    const audibleIds = api.getAudibleTrackIds(project.tracks)

    // 1. 背景
    ctx.fillStyle = preset.background
    ctx.fillRect(0, 0, width, height)

    const areaX = SIDE_PADDING
    const areaY = HUD_TOP_OFFSET
    const areaW = Math.max(120, width - SIDE_PADDING * 2)
    const areaH = Math.max(120, height - HUD_TOP_OFFSET - SIDE_PADDING)

    const keyboardH = Math.max(56, Math.min(112, Math.floor(areaH * 0.2)))
    const fallTop = areaY
    const hitLineY = areaY + areaH - keyboardH
    const fallH = Math.max(40, hitLineY - fallTop)

    // 現在鳴っている音ごとの色を集計
    const activeKeyColors = new Map()
    for (const track of project.tracks) {
      if (!audibleIds.has(track.id) || track.type === 'drum') continue
      const color = trackColors[track.colorIndex % trackColors.length] ?? theme.accent
      for (const note of track.notes) {
        if (isNoteActiveAtTick(note, currentTick)) {
          activeKeyColors.set(note.pitch, color)
        }
      }
    }

    const { minPitch, maxPitch } = computeKeyboardRange(project, audibleIds)
    const layout = buildKeyboardLayout(minPitch, maxPitch, areaX, areaW)
    const isDark = isDarkHexColor(theme.surface || preset.background)

    // 2. 落下エリア（黒鍵レーンの背景・オクターブ線・小節/拍グリッド・降ってくるノーツ）
    ctx.save()
    ctx.beginPath()
    ctx.rect(areaX, fallTop, areaW, fallH)
    ctx.clip()

    // パネル背景
    ctx.fillStyle = theme.surface
    ctx.fillRect(areaX, fallTop, areaW, fallH)

    // 黒鍵列の薄いレーン帯（ダーク時は背景色で暗く、ライト時は補助背景色で暗く）
    for (const slot of layout.orderedBlack) {
      ctx.fillStyle = isDark ? preset.background : theme.surfaceAlt
      ctx.globalAlpha = isDark ? 0.6 : 0.5
      ctx.fillRect(slot.x, fallTop, slot.w, fallH)
    }

    // オクターブ境界（C）の縦線
    for (const slot of layout.orderedWhite) {
      if (((slot.pitch % 12) + 12) % 12 === 0) {
        ctx.strokeStyle = theme.border
        ctx.globalAlpha = 0.65
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.moveTo(slot.x, fallTop)
        ctx.lineTo(slot.x, hitLineY)
        ctx.stroke()
      }
    }

    // 下向きに流れる拍・小節グリッド
    const visibleTicks = api.TICKS_PER_BAR * VISIBLE_BARS
    const pxPerTick = fallH / visibleTicks
    const startVisibleTick = currentTick
    const endVisibleTick = currentTick + visibleTicks
    const firstBeat = Math.ceil(startVisibleTick / api.PPQN) * api.PPQN

    for (let tick = firstBeat; tick <= endVisibleTick; tick += api.PPQN) {
      const y = hitLineY - (tick - currentTick) * pxPerTick
      const isBar = ((tick % api.TICKS_PER_BAR) + api.TICKS_PER_BAR) % api.TICKS_PER_BAR === 0
      ctx.strokeStyle = preset.gridColor
      ctx.globalAlpha = isBar ? 0.85 : 0.35
      ctx.lineWidth = isBar ? 1.2 : 0.75
      ctx.beginPath()
      ctx.moveTo(areaX, y)
      ctx.lineTo(areaX + areaW, y)
      ctx.stroke()

      if (isBar) {
        const rawBar = Math.floor(tick / api.TICKS_PER_BAR)
        const wrappedBar = project.loopEnabled
          ? (((rawBar % project.bars) + project.bars) % project.bars) + 1
          : rawBar + 1
        if (project.loopEnabled || (rawBar >= 0 && rawBar < project.bars)) {
          ctx.globalAlpha = 0.75
          ctx.font = `500 10px ${theme.fontMono}`
          ctx.fillStyle = theme.textMuted
          ctx.textAlign = 'left'
          ctx.textBaseline = 'bottom'
          ctx.fillText(`B${wrappedBar}`, areaX + 6, y - 3)
        }
      }
    }
    ctx.globalAlpha = 1

    // 降ってくるシンセノーツ（白鍵 → 黒鍵の順で描画）
    const loopOffsets = project.loopEnabled ? [0, totalTicks] : [0]
    for (const passBlack of [false, true]) {
      for (const track of project.tracks) {
        if (!audibleIds.has(track.id) || track.type === 'drum') continue
        const color = trackColors[track.colorIndex % trackColors.length] ?? theme.accent

        for (const offset of loopOffsets) {
          for (const note of track.notes) {
            const slot = layout.slots.get(note.pitch)
            if (!slot || slot.isBlack !== passBlack) continue

            const nStart = note.startTick + offset
            const nEnd = nStart + note.durationTick
            if (nEnd < startVisibleTick || nStart > endVisibleTick) continue

            const yBottom = hitLineY - (nStart - currentTick) * pxPerTick
            const yTop = hitLineY - (nEnd - currentTick) * pxPerTick
            const clippedBottom = Math.min(hitLineY, yBottom)
            const clippedTop = Math.max(fallTop - 4, yTop)
            const h = Math.max(4, clippedBottom - clippedTop)
            const isActive = nStart <= currentTick && nEnd > currentTick

            const inset = slot.isBlack ? 0.6 : 1.5
            const barX = slot.x + inset
            const barW = Math.max(3, slot.w - inset * 2)

            ctx.fillStyle = color
            ctx.globalAlpha = isActive ? 1.0 : preset.noteOpacity * 0.8
            api.drawRoundedRect(ctx, barX, clippedTop, barW, h, Math.min(4, barW / 2))
            ctx.fill()

            ctx.strokeStyle = theme.surface
            ctx.globalAlpha = isActive ? 0.55 : 0.25
            ctx.lineWidth = 1
            ctx.stroke()
          }
        }
      }
    }
    ctx.globalAlpha = 1
    ctx.restore()

    // 3. 判定ライン
    ctx.strokeStyle = theme.accent
    ctx.globalAlpha = 0.45
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(areaX, hitLineY)
    ctx.lineTo(areaX + areaW, hitLineY)
    ctx.stroke()
    ctx.globalAlpha = 1

    // 4. 下部ピアノ鍵盤（現在鳴っている鍵盤をトラック色で強調）
    const kbY = hitLineY + 1
    const kbH = Math.max(16, keyboardH - 1)
    const whiteKeyFill = isDark
      ? theme.tokens?.['--border-strong']?.trim() || theme.surfaceAlt
      : theme.surfaceAlt
    const whiteKeyStroke = isDark ? preset.background : theme.border

    for (const slot of layout.orderedWhite) {
      const hitColor = activeKeyColors.get(slot.pitch)
      const isOctaveC = ((slot.pitch % 12) + 12) % 12 === 0

      api.drawRoundedRect(ctx, slot.x + 0.5, kbY, Math.max(2, slot.w - 1), kbH, 3)
      ctx.fillStyle = hitColor ?? whiteKeyFill
      ctx.fill()
      ctx.strokeStyle = whiteKeyStroke
      ctx.lineWidth = 0.9
      ctx.stroke()

      if (isOctaveC && layout.whiteKeyWidth >= 14) {
        const octave = Math.floor(slot.pitch / 12) - 1
        ctx.font = `500 9px ${theme.fontMono}`
        ctx.fillStyle = hitColor ? theme.surface : isDark ? theme.textSecondary : theme.textMuted
        ctx.textAlign = 'center'
        ctx.textBaseline = 'bottom'
        ctx.fillText(`C${octave}`, slot.x + slot.w / 2, kbY + kbH - 5)
      }
    }

    const blackH = kbH * 0.62
    for (const slot of layout.orderedBlack) {
      const hitColor = activeKeyColors.get(slot.pitch)
      api.drawRoundedRect(ctx, slot.x, kbY, Math.max(2, slot.w), blackH, 2.5)
      if (hitColor) {
        ctx.fillStyle = hitColor
        ctx.fill()
      } else if (isDark) {
        ctx.fillStyle = preset.background
        ctx.fill()
        ctx.strokeStyle = theme.border
        ctx.lineWidth = 0.8
        ctx.stroke()
      } else {
        ctx.fillStyle = theme.surface
        ctx.fill()
        ctx.fillStyle = theme.textPrimary
        ctx.globalAlpha = 0.82
        ctx.fill()
        ctx.globalAlpha = 1
      }
    }
  }
}
