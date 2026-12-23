import type { MergedThemeTextures, ThemeTextureSlotId } from '@core/types'

export type CanvasDrawableSource = HTMLImageElement | HTMLCanvasElement | ImageBitmap

export interface PianoRollLoadedTexture {
  readonly src: string
  readonly image: HTMLImageElement
  readonly bitmap: ImageBitmap | null
  readonly width: number
  readonly height: number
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

interface BakedSpriteEntry {
  source: CanvasDrawableSource
  promoting: boolean
}

const MAX_TINT_CACHE_ENTRIES = 64
const MAX_SPRITE_CACHE_ENTRIES = 256
const MIN_TILE_PATTERN_SIZE = 64

const tintCache = new Map<string, HTMLCanvasElement>()
const spriteCache = new Map<string, BakedSpriteEntry>()
const expandedTileCache = new WeakMap<HTMLImageElement, HTMLCanvasElement | HTMLImageElement>()
const tilePatternCache = new WeakMap<
  CanvasRenderingContext2D,
  WeakMap<HTMLImageElement, CanvasPattern | null>
>()

function closeBitmapSafe(source: CanvasDrawableSource): void {
  if (typeof ImageBitmap !== 'undefined' && source instanceof ImageBitmap) {
    source.close()
  }
}

function evictOldestSpriteIfNeeded(): void {
  if (spriteCache.size < MAX_SPRITE_CACHE_ENTRIES) return
  const oldestKey = spriteCache.keys().next().value
  if (oldestKey === undefined) return
  const oldest = spriteCache.get(oldestKey)
  spriteCache.delete(oldestKey)
  if (oldest) {
    closeBitmapSafe(oldest.source)
  }
}

export function clearPianoRollTextureCaches(): void {
  for (const entry of spriteCache.values()) {
    closeBitmapSafe(entry.source)
  }
  spriteCache.clear()
  tintCache.clear()
}

export function loadPianoRollTextures(
  merged: MergedThemeTextures | undefined,
  onUpdate: (next: PianoRollTextureSet) => void
): () => void {
  if (!merged || typeof Image === 'undefined') {
    onUpdate(EMPTY_PIANO_ROLL_TEXTURES)
    return () => {
      clearPianoRollTextureCaches()
    }
  }

  let cancelled = false
  const ownedBitmaps: ImageBitmap[] = []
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
      clearPianoRollTextureCaches()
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
      const loaded: PianoRollLoadedTexture = {
        src: slot.url,
        image: img,
        bitmap: null,
        width: img.naturalWidth,
        height: img.naturalHeight,
        slice: slot.slice,
        tint: slot.tint
      }
      loadedSlots[slotId] = loaded
      emit()

      if (typeof createImageBitmap === 'function') {
        void createImageBitmap(img)
          .then((bitmap) => {
            if (cancelled) {
              bitmap.close()
              return
            }
            ownedBitmaps.push(bitmap)
            loadedSlots[slotId] = { ...loaded, bitmap }
            emit()
          })
          .catch(() => {
            // Fall back cleanly to HTMLImageElement if ImageBitmap creation fails
          })
      }
    }
    img.src = slot.url
  }

  return () => {
    cancelled = true
    for (const bitmap of ownedBitmaps) {
      bitmap.close()
    }
    ownedBitmaps.length = 0
    clearPianoRollTextureCaches()
  }
}

export function getTintedTextureSource(
  image: HTMLImageElement,
  color: string,
  pixelated: boolean
): HTMLCanvasElement | HTMLImageElement {
  if (typeof document === 'undefined') return image
  const key = `${image.src}|${color}|${pixelated ? 1 : 0}`
  const cached = tintCache.get(key)
  if (cached) {
    tintCache.delete(key)
    tintCache.set(key, cached)
    return cached
  }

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

/**
 * Returns a single pre-baked `(w x h)` 9-slice sprite (optionally tinted) for fast
 * single-call blitting. Automatically promotes the baked canvas to a GPU-friendly
 * `ImageBitmap` so repeated draws avoid CPU->GPU texture uploads.
 */
export function getBakedNineSliceSprite(
  tex: PianoRollLoadedTexture,
  w: number,
  h: number,
  tintColor: string | null,
  pixelated: boolean,
  onPromote?: () => void
): CanvasDrawableSource | null {
  if (typeof document === 'undefined') return null
  const dw = Math.max(1, Math.round(w))
  const dh = Math.max(1, Math.round(h))
  const effectiveTint = tex.tint && tintColor ? tintColor : ''
  const key = `${tex.src}|${dw}x${dh}|${effectiveTint}|${pixelated ? 1 : 0}`

  const existing = spriteCache.get(key)
  if (existing) {
    spriteCache.delete(key)
    spriteCache.set(key, existing)
    return existing.source
  }

  const offscreen = document.createElement('canvas')
  offscreen.width = dw
  offscreen.height = dh
  const octx = offscreen.getContext('2d')
  if (!octx) return null

  const baseSource = effectiveTint
    ? getTintedTextureSource(tex.image, effectiveTint, pixelated)
    : (tex.bitmap ?? tex.image)

  drawNineSlice(octx, baseSource, 0, 0, dw, dh, tex.slice, pixelated)

  evictOldestSpriteIfNeeded()
  const entry: BakedSpriteEntry = { source: offscreen, promoting: false }
  spriteCache.set(key, entry)

  if (typeof createImageBitmap === 'function') {
    entry.promoting = true
    void createImageBitmap(offscreen)
      .then((bitmap) => {
        const current = spriteCache.get(key)
        if (current !== entry) {
          bitmap.close()
          return
        }
        entry.source = bitmap
        entry.promoting = false
        onPromote?.()
      })
      .catch(() => {
        entry.promoting = false
      })
  }

  return entry.source
}

function getExpandedTileSource(
  image: HTMLImageElement,
  pixelated: boolean
): HTMLCanvasElement | HTMLImageElement {
  const cached = expandedTileCache.get(image)
  if (cached) return cached

  const w = image.naturalWidth
  const h = image.naturalHeight
  if (
    typeof document === 'undefined' ||
    w <= 0 ||
    h <= 0 ||
    (w >= MIN_TILE_PATTERN_SIZE && h >= MIN_TILE_PATTERN_SIZE)
  ) {
    expandedTileCache.set(image, image)
    return image
  }

  const cols = Math.ceil(MIN_TILE_PATTERN_SIZE / w)
  const rows = Math.ceil(MIN_TILE_PATTERN_SIZE / h)
  const tileCanvas = document.createElement('canvas')
  tileCanvas.width = cols * w
  tileCanvas.height = rows * h
  const tctx = tileCanvas.getContext('2d')
  if (!tctx) {
    expandedTileCache.set(image, image)
    return image
  }

  tctx.imageSmoothingEnabled = !pixelated
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      tctx.drawImage(image, c * w, r * h)
    }
  }
  expandedTileCache.set(image, tileCanvas)
  return tileCanvas
}

export function getTilePattern(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  pixelated = true
): CanvasPattern | null {
  let byImage = tilePatternCache.get(ctx)
  if (!byImage) {
    byImage = new WeakMap<HTMLImageElement, CanvasPattern | null>()
    tilePatternCache.set(ctx, byImage)
  }
  if (byImage.has(image)) {
    return byImage.get(image) ?? null
  }
  const expanded = getExpandedTileSource(image, pixelated)
  const pattern = ctx.createPattern(expanded, 'repeat')
  byImage.set(image, pattern)
  return pattern
}

/**
 * Draws a 9-slice scalable texture onto a 2D canvas context so corner pixels
 * and border bevels stay sharp at any destination width/height.
 */
export function drawNineSlice(
  ctx: CanvasRenderingContext2D,
  source: CanvasDrawableSource,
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
