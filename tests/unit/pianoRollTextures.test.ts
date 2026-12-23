// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearPianoRollTextureCaches,
  getBakedNineSliceSprite,
  loadPianoRollTextures,
  type PianoRollLoadedTexture
} from '@renderer/components/pianoRoll/pianoRollTextures'

class FakeImageBitmap {
  readonly width: number
  readonly height: number
  closed = false

  constructor(width = 16, height = 16) {
    this.width = width
    this.height = height
  }

  close(): void {
    this.closed = true
  }
}

function makeLoadedTexture(src: string): PianoRollLoadedTexture {
  const img = new Image()
  Object.defineProperty(img, 'naturalWidth', { value: 16, configurable: true })
  Object.defineProperty(img, 'naturalHeight', { value: 16, configurable: true })
  img.src = src
  return {
    src,
    image: img,
    bitmap: null,
    width: 16,
    height: 16,
    slice: [3, 3, 3, 3],
    tint: false
  }
}

describe('pianoRollTextures cache lifecycle and LRU eviction', () => {
  const origImageBitmap = globalThis.ImageBitmap
  const origCreateImageBitmap = globalThis.createImageBitmap
  const origGetContext = HTMLCanvasElement.prototype.getContext

  beforeEach(() => {
    clearPianoRollTextureCaches()
    globalThis.ImageBitmap = FakeImageBitmap as unknown as typeof ImageBitmap
    globalThis.createImageBitmap = vi.fn(async (src: ImageBitmapSource) => {
      const w = (src as { width?: number }).width ?? 16
      const h = (src as { height?: number }).height ?? 16
      return new FakeImageBitmap(w, h) as unknown as ImageBitmap
    })
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
      imageSmoothingEnabled: true,
      globalCompositeOperation: 'source-over',
      fillStyle: '',
      drawImage: vi.fn(),
      fillRect: vi.fn()
    })) as unknown as typeof HTMLCanvasElement.prototype.getContext
  })

  afterEach(() => {
    clearPianoRollTextureCaches()
    globalThis.ImageBitmap = origImageBitmap
    globalThis.createImageBitmap = origCreateImageBitmap
    HTMLCanvasElement.prototype.getContext = origGetContext
  })

  it('evicts least-recently-used baked sprites rather than frequently reused hot sprites', async () => {
    const hotTex = makeLoadedTexture('onkai-theme://assets/packs/p/textures/pr-key-white.png')
    const coldTex = makeLoadedTexture('onkai-theme://assets/packs/p/textures/pr-note.png')

    // First entry inserted: frequently reused keyboard key sprite
    getBakedNineSliceSprite(hotTex, 56, 16, null, true)
    // Second entry inserted: one-off cold sprite
    getBakedNineSliceSprite(coldTex, 20, 14, null, true)
    await Promise.resolve()

    const hotBitmap = getBakedNineSliceSprite(
      hotTex,
      56,
      16,
      null,
      true
    ) as unknown as FakeImageBitmap
    const coldBitmap = getBakedNineSliceSprite(
      coldTex,
      20,
      14,
      null,
      true
    ) as unknown as FakeImageBitmap
    expect(hotBitmap).toBeInstanceOf(FakeImageBitmap)
    expect(coldBitmap).toBeInstanceOf(FakeImageBitmap)

    // Touch hot sprite again so cold sprite becomes the LRU candidate
    expect(getBakedNineSliceSprite(hotTex, 56, 16, null, true)).toBe(hotBitmap)

    // Fill cache past its 256-entry limit with unique note sizes
    for (let i = 0; i < 255; i++) {
      getBakedNineSliceSprite(coldTex, 30 + i, 14, null, true)
    }

    // LRU must keep the recently touched hot sprite alive and evict the untouched cold sprite
    expect(hotBitmap.closed).toBe(false)
    expect(coldBitmap.closed).toBe(true)
  })

  it('releases baked sprite ImageBitmaps when loadPianoRollTextures cleanup runs on unmount', async () => {
    const cleanup = loadPianoRollTextures(
      {
        pixelated: true,
        slots: {}
      },
      () => {}
    )

    const tex = makeLoadedTexture('onkai-theme://assets/packs/p/textures/pr-note.png')
    getBakedNineSliceSprite(tex, 40, 14, null, true)
    await Promise.resolve()

    const bakedBitmap = getBakedNineSliceSprite(
      tex,
      40,
      14,
      null,
      true
    ) as unknown as FakeImageBitmap
    expect(bakedBitmap).toBeInstanceOf(FakeImageBitmap)
    expect(bakedBitmap.closed).toBe(false)

    // Unmount cleanup must close cached GPU ImageBitmaps to prevent memory leaks
    cleanup()
    expect(bakedBitmap.closed).toBe(true)
  })
})
