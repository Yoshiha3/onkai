import type { VisualizerPreset } from '@core/types'
import { MinimalFlowRenderer } from '../MinimalFlowRenderer'
import type { VisualizerPluginFrameState } from '../sandboxProtocol'

const renderer = new MinimalFlowRenderer()

export default {
  render(
    ctx: CanvasRenderingContext2D,
    frame: VisualizerPluginFrameState,
    preset: VisualizerPreset
  ): void {
    renderer.render(ctx, frame, preset)
  }
}
