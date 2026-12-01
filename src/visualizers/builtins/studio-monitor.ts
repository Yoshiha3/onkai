import type { VisualizerPreset } from '@core/types'
import { StudioMonitorRenderer } from '../StudioMonitorRenderer'
import type { VisualizerPluginFrameState } from '../sandboxProtocol'

const renderer = new StudioMonitorRenderer()

export default {
  render(
    ctx: CanvasRenderingContext2D,
    frame: VisualizerPluginFrameState,
    preset: VisualizerPreset
  ): void {
    renderer.render(ctx, frame, preset)
  }
}
