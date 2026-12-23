import type { MergedThemeTextures, ThemeTextureSlotId } from '@core/types'

export interface PianoRollLoadedTexture {
  readonly image: HTMLImageElement
  readonly slice: readonly [number, number, number, number]
  readonly tint: boolean
}

export interface PianoRollTextureSet {
  readonly pixelated: boolean
  readonly slots: Partial<Record<ThemeTextureSlotId, PianoRollLoadedTexture>>
}

export const EMPTY_PIANO_ROLL_TEXTURES: PianoRollTextureSet = {
  pixelated: false,
  slots: {}
}

const MAX_TINT_CACHE_ENTRIES = 128
const tintCache = new Map<string, HTMLCanvasElement>()
const tilePatternCache = new WeakMap<
  CanvasRenderingContext2D,
  WeakMap<HTMLImageElement, CanvasPattern | null>
>()

export function loadPianoRollTextures(
  merged: MergedThemeTextures | undefined,
  onUpdate: (next: PianoRollTextureSet) => void
): () => void {
  if (!merged || typeof Image === 'undefined') {
    onUpdate(EMPTY_PIANO_ROLL_TEXTURES)
    return () => {}
  }

  let cancelled = false
  const loadedSlots: Partial<Record<ThemeTextureSlotId, PianoRollLoadedTexture>> = {}
  const entries = Object.entries(merged.slots).filter(
    ([id, slot]) => id.startsWith('pr-') && slot !== undefined
  )

  const emit = (): void => {
    if (cancelled) return
    onUpdate({
      pixelated: merged.pixelated,
      slots: { ...loadedSlots }
    })
  }

  if (entries.length === 0) {
    emit()
    return () => {
      cancelled = true
    }
  }

  emit()

  for (const [rawId, slot] of entries) {
    if (!slot) continue
    const slotId = rawId as ThemeTextureSlotId
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      if (cancelled || img.naturalWidth === 0 || img.naturalHeight === 0) return
      loadedSlots[slotId] = {
        image: img,
        slice: slot.slice,
        tint: slot.tint
      }
      emit()
    }
    img.src = slot.url
  }

  return () => {
    cancelled = true
  }
}

export function getTintedTextureSource(
  image: HTMLImageElement,
  color: string,
  pixelated: boolean
): HTMLCanvasElement | HTMLImageElement {
  if (typeof document === 'undefined') return image
  const key = `${image.src}|${color}`
  const cached = tintCache.get(key)
  if (cached) return cached

  const w = image.naturalWidth
  const h = image.naturalHeight
  if (w <= 0 || h <= 0) return image

  const offscreen = document.createElement('canvas')
  offscreen.width = w
  offscreen.height = h
  const octx = offscreen.getContext('2d')
  if (!octx) return image

  octx.imageSmoothingEnabled = !pixelated
  octx.drawImage(image, 0, 0)
  octx.globalCompositeOperation = 'multiply'
  octx.fillStyle = color
  octx.fillRect(0, 0, w, h)
  octx.globalCompositeOperation = 'destination-in'
  octx.drawImage(image, 0, 0)
  octx.globalCompositeOperation = 'source-over'

  if (tintCache.size >= MAX_TINT_CACHE_ENTRIES) {
    const oldestKey = tintCache.keys().next().value
    if (oldestKey !== undefined) {
      tintCache.delete(oldestKey)
    }
  }
  tintCache.set(key, offscreen)
  return offscreen
}

export function getTilePattern(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement
): CanvasPattern | null {
  let byImage = tilePatternCache.get(ctx)
  if (!byImage) {
    byImage = new WeakMap<HTMLImageElement, CanvasPattern | null>()
    tilePatternCache.set(ctx, byImage)
  }
  if (byImage.has(image)) {
    return byImage.get(image) ?? null
  }
  const pattern = ctx.createPattern(image, 'repeat')
  byImage.set(image, pattern)
  return pattern
}

/**
 * Draws a 9-slice scalable texture onto a 2D canvas context so corner pixels
 * and border bevels stay sharp at any destination width/height.
 */
export function drawNineSlice(
  ctx: CanvasRenderingContext2D,
  source: HTMLImageElement | HTMLCanvasElement,
  x: number,
  y: number,
  w: number,
  h: number,
  slice: readonly [number, number, number, number],
  pixelated: boolean
): void {
  const sw = source instanceof HTMLImageElement ? source.naturalWidth : source.width
  const sh = source instanceof HTMLImageElement ? source.naturalHeight : source.height
  if (sw <= 0 || sh <= 0 || w <= 0 || h <= 0) return

  const dx = Math.round(x)
  const dy = Math.round(y)
  const dw = Math.max(1, Math.round(w))
  const dh = Math.max(1, Math.round(h))

  const [rawTop, rawRight, rawBottom, rawLeft] = slice
  const st = Math.min(rawTop, Math.floor(sh / 2))
  const sb = Math.min(rawBottom, Math.floor(sh / 2))
  const sl = Math.min(rawLeft, Math.floor(sw / 2))
  const sr = Math.min(rawRight, Math.floor(sw / 2))

  const dt = Math.min(st, Math.floor(dh / 2))
  const db = Math.min(sb, Math.floor(dh / 2))
  const dl = Math.min(sl, Math.floor(dw / 2))
  const dr = Math.min(sr, Math.floor(dw / 2))

  const smw = Math.max(0, sw - sl - sr)
  const smh = Math.max(0, sh - st - sb)
  const dmw = Math.max(0, dw - dl - dr)
  const dmh = Math.max(0, dh - dt - db)

  const prevSmoothing = ctx.imageSmoothingEnabled
  ctx.imageSmoothingEnabled = !pixelated

  // Corners
  if (dl > 0 && dt > 0) ctx.drawImage(source, 0, 0, sl, st, dx, dy, dl, dt)
  if (dr > 0 && dt > 0) ctx.drawImage(source, sw - sr, 0, sr, st, dx + dw - dr, dy, dr, dt)
  if (dl > 0 && db > 0) ctx.drawImage(source, 0, sh - sb, sl, sb, dx, dy + dh - db, dl, db)
  if (dr > 0 && db > 0)
    ctx.drawImage(source, sw - sr, sh - sb, sr, sb, dx + dw - dr, dy + dh - db, dr, db)

  // Edges
  if (dmw > 0 && dt > 0 && smw > 0) ctx.drawImage(source, sl, 0, smw, st, dx + dl, dy, dmw, dt)
  if (dmw > 0 && db > 0 && smw > 0)
    ctx.drawImage(source, sl, sh - sb, smw, sb, dx + dl, dy + dh - db, dmw, db)
  if (dl > 0 && dmh > 0 && smh > 0) ctx.drawImage(source, 0, st, sl, smh, dx, dy + dt, dl, dmh)
  if (dr > 0 && dmh > 0 && smh > 0)
    ctx.drawImage(source, sw - sr, st, sr, smh, dx + dw - dr, dy + dt, dr, dmh)

  // Center
  if (dmw > 0 && dmh > 0 && smw > 0 && smh > 0) {
    ctx.drawImage(source, sl, st, smw, smh, dx + dl, dy + dt, dmw, dmh)
  }

  ctx.imageSmoothingEnabled = prevSmoothing
}
