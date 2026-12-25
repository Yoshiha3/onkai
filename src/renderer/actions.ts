import type { LeaveDecision } from '@persistence/types'
import { audioEngine, audioExporterRegistry, versionPreview } from './audioContext'
import { formatError, sanitizeFileName } from './store/helpers'
import { defaultPlatform, projectStore } from './store/useProjectStore'

export { sanitizeFileName }

function askUnsavedDecision(
  actionContext: string,
  saveLabel: string,
  discardLabel: string
): () => Promise<LeaveDecision> {
  return () => {
    const state = projectStore.getState()
    return state.requestLeaveDecision({
      message: `「${state.project.title}」に未保存の変更があります。${actionContext}前に保存しますか？`,
      saveLabel,
      discardLabel
    })
  }
}

export function togglePlayPause(): void {
  const state = projectStore.getState()
  if (audioEngine.getIsPlaying()) {
    audioEngine.pause()
    state.setIsPlaying(false)
  } else {
    versionPreview.stop()
    audioEngine.play()
    state.setIsPlaying(true)
  }
}

export function stopPlayback(): void {
  versionPreview.stop()
  audioEngine.stop()
  projectStore.getState().setIsPlaying(false)
}

export function switchProjectVersionWithAudioStop(versionId: string): boolean {
  stopPlayback()
  return projectStore.getState().switchProjectVersion(versionId)
}

export function createProjectVersionWithAudioStop(name: string): boolean {
  stopPlayback()
  return projectStore.getState().createProjectVersion(name)
}

export async function requestReturnToHome(): Promise<boolean> {
  const state = projectStore.getState()
  const left = await state.returnToHome(
    askUnsavedDecision('ホーム画面へ戻る', '保存して戻る', '保存せず戻る')
  )
  if (left) {
    stopPlayback()
  }
  return left
}

export async function requestNewProject(): Promise<boolean> {
  const state = projectStore.getState()
  if (state.viewMode !== 'home') {
    const canLeave = await state.prepareLeaveCurrentProject(
      askUnsavedDecision('新規プロジェクトを作成する', '保存して作成', '保存せず作成')
    )
    if (!canLeave) return false
  }
  stopPlayback()
  const created = await state.createWorkspaceProject('empty', { openImmediately: true })
  return created !== null
}

export async function requestOpenExternalProject(): Promise<boolean> {
  const state = projectStore.getState()
  if (state.viewMode !== 'home') {
    const canLeave = await state.prepareLeaveCurrentProject(
      askUnsavedDecision('別のプロジェクトを開く', '保存して開く', '保存せず開く')
    )
    if (!canLeave) return false
  }
  stopPlayback()
  return state.openProject()
}

export async function requestApplyUpdate(): Promise<boolean> {
  const state = projectStore.getState()
  const applied = await state.applyUpdate(
    askUnsavedDecision('アップデートのために再起動する', '保存して再起動', '保存せず再起動')
  )
  if (applied && state.updateState.mode === 'auto') {
    stopPlayback()
  }
  return applied
}

export async function exportCurrentProject(exporterId?: string): Promise<boolean> {
  try {
    const { project, mergedSounds } = projectStore.getState()
    const exporter = exporterId
      ? audioExporterRegistry.get(exporterId)
      : audioExporterRegistry.getDefault()
    const bytes = await exporter.export(project, mergedSounds.instruments)
    const fileName = `${sanitizeFileName(project.title)}.${exporter.extension}`
    const result = await defaultPlatform.saveExportFile({
      suggestedName: fileName,
      filterName: exporter.label,
      extension: exporter.extension,
      data: bytes
    })
    return !result.canceled
  } catch (err) {
    projectStore.setState({ statusMessage: `書き出しに失敗しました: ${formatError(err)}` })
    return false
  }
}
