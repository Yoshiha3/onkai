import type { VisualizerPreset } from '@core/types'
import { PixelStageRenderer } from '../PixelStageRenderer'
import type { VisualizerPluginFrameState } from '../sandboxProtocol'

const renderer = new PixelStageRenderer()

export default {
  render(
    ctx: CanvasRenderingContext2D,
    frame: VisualizerPluginFrameState,
    preset: VisualizerPreset
  ): void {
    renderer.render(ctx, frame, preset)
  }
}
