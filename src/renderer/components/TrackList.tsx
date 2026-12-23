import { useCallback, useEffect, useRef, useState } from 'react'
import { TRACK_TYPES } from '@core/trackTypes'
import { TRACK_PALETTE_SIZE } from '@core/types'
import { extractSoundPackIdFromInstrumentId } from '@packs/packMerger'
import { isImeComposing } from '../shortcuts'
import { projectStore, useProjectStore } from '../store/useProjectStore'
import styles from './TrackList.module.css'

export function TrackList() {
  const tracks = useProjectStore((s) => s.project.tracks)
  const selectedTrackId = useProjectStore((s) => s.selectedTrackId)
  const instruments = useProjectStore((s) => s.mergedSounds.instruments)
  const availableSoundPacks = useProjectStore((s) => s.availableSoundPacks)
  const setSelectedTrackId = useProjectStore((s) => s.setSelectedTrackId)
  const addTrack = useProjectStore((s) => s.addTrack)
  const removeTrack = useProjectStore((s) => s.removeTrack)
  const reorderTracks = useProjectStore((s) => s.reorderTracks)
  const updateTrack = useProjectStore((s) => s.updateTrack)
  const toggleMute = useProjectStore((s) => s.toggleMute)
  const toggleSolo = useProjectStore((s) => s.toggleSolo)

  const [editingTrackId, setEditingTrackId] = useState<string | null>(null)
  const [draftName, setDraftName] = useState('')
  const renameSettledRef = useRef(false)
  const volumeDragRef = useRef<{ trackId: string; initialVolume: number } | null>(null)
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null)
  const [dropTargetIndex, setDropTargetIndex] = useState<number | null>(null)

  const canReorder = tracks.length > 1

  const startRename = (trackId: string, currentName: string): void => {
    renameSettledRef.current = false
    setEditingTrackId(trackId)
    setDraftName(currentName)
  }

  const commitRename = (trackId: string, currentName: string): void => {
    if (renameSettledRef.current) return
    renameSettledRef.current = true
    const trimmed = draftName.trim()
    setEditingTrackId(null)
    if (trimmed.length > 0 && trimmed !== currentName) {
      updateTrack(trackId, { name: trimmed })
    }
  }

  const cancelRename = (): void => {
    renameSettledRef.current = true
    setEditingTrackId(null)
  }

  const finishVolumeDrag = useCallback((): void => {
    const active = volumeDragRef.current
    if (!active) return
    volumeDragRef.current = null
    const state = projectStore.getState()
    const currentTrack = state.project.tracks.find((t) => t.id === active.trackId)
    if (currentTrack && currentTrack.volume !== active.initialVolume) {
      state.commitProjectSnapshot(state.project)
    }
  }, [])

  useEffect(() => {
    window.addEventListener('pointerup', finishVolumeDrag)
    window.addEventListener('pointercancel', finishVolumeDrag)
    return () => {
      window.removeEventListener('pointerup', finishVolumeDrag)
      window.removeEventListener('pointercancel', finishVolumeDrag)
    }
  }, [finishVolumeDrag])

  const clearDragState = (): void => {
    setDraggingIndex(null)
    setDropTargetIndex(null)
  }

  const handleDropOnTrack = (targetIndex: number): void => {
    if (draggingIndex !== null && draggingIndex !== targetIndex) {
      reorderTracks(draggingIndex, targetIndex)
    }
    clearDragState()
  }

  return (
    <aside className={styles.sidebar} data-ui-part="panel" data-testid="track-list">
      <div className={styles.header}>
        <span className={styles.heading}>Tracks</span>
        <div className={styles.addButtons}>
          {TRACK_TYPES.map((spec) => (
            <button
              key={spec.type}
              type="button"
              className={styles.smallBtn}
              onClick={() => addTrack(spec.type)}
              data-testid={`add-${spec.type}-track-btn`}
            >
              {spec.addButtonLabel}
            </button>
          ))}
        </div>
      </div>

      <div className={styles.list}>
        {tracks.map((track, idx) => {
          const isSelected = track.id === selectedTrackId
          const compatibleInstruments = instruments.filter((i) => i.type === track.type)
          const isMissingInstrument = !compatibleInstruments.some(
            (i) => i.id === track.instrumentId
          )
          const missingPackId = isMissingInstrument
            ? extractSoundPackIdFromInstrumentId(track.instrumentId)
            : null
          const isPackInstalled =
            missingPackId !== null && availableSoundPacks.some((p) => p.meta.id === missingPackId)
          const missingOptionLabel = isPackInstalled
            ? `⚠ 無効: ${track.instrumentId}（無音）`
            : `⚠ 未導入: ${track.instrumentId}（無音）`
          const instrumentGroups: Array<{ label: string; items: typeof compatibleInstruments }> = []
          for (const inst of compatibleInstruments) {
            const label = inst.packName ?? '標準'
            const existing = instrumentGroups.find((g) => g.label === label)
            if (existing) existing.items.push(inst)
            else instrumentGroups.push({ label, items: [inst] })
          }
          const isDragging = draggingIndex === idx
          const isDropAbove =
            draggingIndex !== null && dropTargetIndex === idx && draggingIndex > idx
          const isDropBelow =
            draggingIndex !== null && dropTargetIndex === idx && draggingIndex < idx

          return (
            <div
              key={track.id}
              className={[
                styles.card,
                isSelected ? styles.cardSelected : '',
                isDragging ? styles.cardDragging : '',
                isDropAbove ? styles.cardDropAbove : '',
                isDropBelow ? styles.cardDropBelow : ''
              ]
                .filter(Boolean)
                .join(' ')}
              onClick={() => setSelectedTrackId(track.id)}
              onDragOver={(e) => {
                if (draggingIndex === null) return
                e.preventDefault()
                e.dataTransfer.dropEffect = 'move'
                if (dropTargetIndex !== idx) {
                  setDropTargetIndex(idx)
                }
              }}
              onDrop={(e) => {
                if (draggingIndex === null) return
                e.preventDefault()
                handleDropOnTrack(idx)
              }}
              data-track-card="true"
              data-ui-part="card"
              data-ui-selected={isSelected ? 'true' : undefined}
              data-testid={`track-card-${track.id}`}
            >
              <div
                className={styles.colorBar}
                style={{
                  backgroundColor: `var(--track-color-${track.colorIndex % TRACK_PALETTE_SIZE})`
                }}
              />

              <div className={styles.rowTop}>
                {canReorder && (
                  <span
                    className={styles.dragHandle}
                    draggable
                    title="ドラッグして並べ替え"
                    aria-label={`${track.name} を並べ替え`}
                    onClick={(e) => e.stopPropagation()}
                    onDragStart={(e) => {
                      setDraggingIndex(idx)
                      e.dataTransfer.effectAllowed = 'move'
                      e.dataTransfer.setData('text/plain', track.id)
                      const cardEl = e.currentTarget.closest('[data-track-card]')
                      if (cardEl && typeof e.dataTransfer.setDragImage === 'function') {
                        e.dataTransfer.setDragImage(cardEl, 18, 18)
                      }
                    }}
                    onDragEnd={clearDragState}
                    data-testid={`track-drag-handle-${track.id}`}
                  >
                    ⋮⋮
                  </span>
                )}
                {editingTrackId === track.id ? (
                  <input
                    type="text"
                    className={styles.trackNameInput}
                    value={draftName}
                    autoFocus
                    onFocus={(e) => e.currentTarget.select()}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => setDraftName(e.target.value)}
                    onBlur={() => commitRename(track.id, track.name)}
                    onKeyDown={(e) => {
                      if (isImeComposing(e)) return
                      if (e.key === 'Enter') {
                        e.stopPropagation()
                        commitRename(track.id, track.name)
                      } else if (e.key === 'Escape') {
                        e.stopPropagation()
                        cancelRename()
                      }
                    }}
                    data-testid={`track-name-input-${track.id}`}
                  />
                ) : (
                  <span
                    className={styles.trackName}
                    title="ダブルクリックで名前を変更"
                    onDoubleClick={(e) => {
                      e.stopPropagation()
                      startRename(track.id, track.name)
                    }}
                    data-testid={`track-name-${track.id}`}
                  >
                    {track.name}
                  </span>
                )}
                {tracks.length > 1 && (
                  <button
                    type="button"
                    className={styles.deleteBtn}
                    title="トラックを削除"
                    data-ui-unstyled="true"
                    onClick={(e) => {
                      e.stopPropagation()
                      removeTrack(track.id)
                    }}
                  >
                    ×
                  </button>
                )}
              </div>

              <select
                className={`${styles.instrumentSelect} ${isMissingInstrument ? styles.instrumentSelectMissing : ''}`}
                value={track.instrumentId}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => updateTrack(track.id, { instrumentId: e.target.value })}
                aria-label={`${track.name} 音色`}
                title={
                  isMissingInstrument
                    ? 'このトラックの音色が利用できないため無音になります'
                    : undefined
                }
              >
                {isMissingInstrument && (
                  <option value={track.instrumentId}>{missingOptionLabel}</option>
                )}
                {instrumentGroups.length > 1
                  ? instrumentGroups.map((group) => (
                      <optgroup key={group.label} label={group.label}>
                        {group.items.map((inst) => (
                          <option key={inst.id} value={inst.id}>
                            {inst.name}
                          </option>
                        ))}
                      </optgroup>
                    ))
                  : compatibleInstruments.map((inst) => (
                      <option key={inst.id} value={inst.id}>
                        {inst.name}
                      </option>
                    ))}
              </select>

              <div className={styles.controls} onClick={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  className={`${styles.pillBtn} ${track.muted ? styles.mutedActive : ''}`}
                  onClick={() => toggleMute(track.id)}
                  data-ui-active={track.muted ? 'true' : undefined}
                  data-testid={`mute-btn-${track.id}`}
                  title="ミュート"
                >
                  M
                </button>
                <button
                  type="button"
                  className={`${styles.pillBtn} ${track.solo ? styles.soloActive : ''}`}
                  onClick={() => toggleSolo(track.id)}
                  data-ui-active={track.solo ? 'true' : undefined}
                  data-testid={`solo-btn-${track.id}`}
                  title="ソロ"
                >
                  S
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={track.volume}
                  onPointerDown={() => {
                    volumeDragRef.current = { trackId: track.id, initialVolume: track.volume }
                  }}
                  onChange={(e) => {
                    const nextVolume = Number(e.target.value)
                    const isDragging = volumeDragRef.current?.trackId === track.id
                    updateTrack(
                      track.id,
                      { volume: nextVolume },
                      isDragging ? { recordHistory: false } : undefined
                    )
                  }}
                  onBlur={finishVolumeDrag}
                  className={styles.volumeSlider}
                  title={`音量: ${Math.round(track.volume * 100)}%`}
                />
              </div>
            </div>
          )
        })}
      </div>
    </aside>
  )
}
