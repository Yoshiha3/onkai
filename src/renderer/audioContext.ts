import { AudioEngine } from '@audio/AudioEngine'
import { createDefaultAudioExporterRegistry } from '@audio/AudioExporterRegistry'
import { createDefaultVoiceRegistry } from '@audio/VoiceRegistry'
import { resolveProjectSounds } from '@packs/packMerger'
import { projectStore } from './store/useProjectStore'
import { createDefaultVersionPreviewController } from './versionPreviewAudio'

export const voiceRegistry = createDefaultVoiceRegistry()

export const audioEngine = new AudioEngine(
  () => projectStore.getState().project,
  () => projectStore.getState().mergedSounds.instruments,
  voiceRegistry
)

audioEngine.onPlayStateChange((playing) => {
  if (projectStore.getState().isPlaying !== playing) {
    projectStore.getState().setIsPlaying(playing)
  }
})

export const versionPreview = createDefaultVersionPreviewController({
  voiceRegistry,
  resolveInstruments: (previewProject) => {
    const { availableSoundPacks, mergedSounds } = projectStore.getState()
    return availableSoundPacks.length > 0
      ? resolveProjectSounds(previewProject, availableSoundPacks).instruments
      : mergedSounds.instruments
  },
  onBeforePlay: () => {
    if (audioEngine.getIsPlaying()) {
      audioEngine.pause()
      projectStore.getState().setIsPlaying(false)
    }
  }
})

export const audioExporterRegistry = createDefaultAudioExporterRegistry(voiceRegistry)
