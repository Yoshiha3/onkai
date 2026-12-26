import { useEffect, useMemo, useRef, useState } from 'react'
import { ticksToSeconds } from '@core/musicMath'
import { PPQN, TICKS_PER_BAR, type ProjectVersion } from '@core/types'
import { countVersionNotes, ensureProjectVersions } from '@core/versions'
import { switchProjectVersionWithAudioStop } from '../actions'
import { versionPreview } from '../audioContext'
import { isImeComposing } from '../shortcuts'
import { useProjectStore } from '../store/useProjectStore'
import styles from './VersionModals.module.css'

function formatUpdatedAt(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '—'
  const date = new Date(ms)
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  const hh = String(date.getHours()).padStart(2, '0')
  const mm = String(date.getMinutes()).padStart(2, '0')
  return `${y}/${m}/${d} ${hh}:${mm}`
}

function formatDurationSeconds(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds))
  const mins = Math.floor(safe / 60)
  const secs = safe % 60
  return `${mins}:${String(secs).padStart(2, '0')}`
}

const PREVIEW_SEEK_UPDATE_INTERVAL_MS = 66

export function VersionListModal() {
  const open = useProjectStore((s) => s.versionsModalOpen)
  if (!open) return null
  return <VersionListModalContent />
}

function VersionListModalContent() {
  const setOpen = useProjectStore((s) => s.setVersionsModalOpen)
  const setCreateVersionOpen = useProjectStore((s) => s.setCreateVersionModalOpen)
  const project = useProjectStore((s) => s.project)
  const renameProjectVersion = useProjectStore((s) => s.renameProjectVersion)
  const deleteProjectVersion = useProjectStore((s) => s.deleteProjectVersion)

  const [playingVersionId, setPlayingVersionId] = useState<string | null>(() =>
    versionPreview.getPlayingVersionId()
  )
  const playingVersionIdRef = useRef<string | null>(playingVersionId)
  const [seekTicksById, setSeekTicksById] = useState<Record<string, number>>({})
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingName, setEditingName] = useState('')
  const renameInputRef = useRef<HTMLInputElement>(null)

  const normalized = useMemo(() => ensureProjectVersions(project), [project])
  const sortedVersions = useMemo(() => {
    return [...normalized.versions]
      .map((version, index) => ({ version, index }))
      .sort((a, b) => {
        if (b.version.updatedAtMs !== a.version.updatedAtMs) {
          return b.version.updatedAtMs - a.version.updatedAtMs
        }
        return b.index - a.index
      })
      .map((entry) => entry.version)
  }, [normalized.versions])

  const noteCountByVersionId = useMemo(() => {
    const counts = new Map<string, number>()
    for (const version of sortedVersions) {
      counts.set(version.id, countVersionNotes(version))
    }
    return counts
  }, [sortedVersions])

  useEffect(() => {
    return versionPreview.subscribe((nextPlayingId) => {
      const prev = playingVersionIdRef.current
      playingVersionIdRef.current = nextPlayingId
      setPlayingVersionId(nextPlayingId)
      if (prev && nextPlayingId !== prev) {
        setSeekTicksById((ticks) => ({ ...ticks, [prev]: 0 }))
      }
    })
  }, [])

  // Stop preview playback whenever the modal closes or unmounts
  useEffect(() => {
    return () => {
      versionPreview.stop()
    }
  }, [])

  // Throttle preview seek slider updates (~15fps) while a preview is playing
  useEffect(() => {
    if (!playingVersionId) return
    let rafId = 0
    let lastUpdateMs = -Infinity
    const tickLoop = (nowMs: number): void => {
      if (nowMs - lastUpdateMs >= PREVIEW_SEEK_UPDATE_INTERVAL_MS) {
        lastUpdateMs = nowMs
        const roundedTick = Math.round(versionPreview.getCurrentTick())
        setSeekTicksById((prev) =>
          prev[playingVersionId] === roundedTick
            ? prev
            : { ...prev, [playingVersionId]: roundedTick }
        )
      }
      rafId = requestAnimationFrame(tickLoop)
    }
    rafId = requestAnimationFrame(tickLoop)
    return () => cancelAnimationFrame(rafId)
  }, [playingVersionId])

  useEffect(() => {
    if (!editingId) return
    requestAnimationFrame(() => {
      renameInputRef.current?.focus()
      renameInputRef.current?.select()
    })
  }, [editingId])

  const handleClose = (): void => {
    versionPreview.stop()
    setOpen(false)
  }

  const handleTogglePlay = (version: ProjectVersion): void => {
    if (playingVersionId === version.id) {
      versionPreview.stop()
      return
    }
    const startTick = seekTicksById[version.id] ?? 0
    versionPreview.play(normalized.title, version, startTick)
  }

  const handleSeek = (version: ProjectVersion, nextTick: number): void => {
    const totalTicks = version.bars * TICKS_PER_BAR
    const clamped = Math.max(0, Math.min(totalTicks, Math.round(nextTick)))
    setSeekTicksById((prev) => ({ ...prev, [version.id]: clamped }))
    if (playingVersionId === version.id) {
      versionPreview.seek(version.id, clamped)
    }
  }

  const handleSwitch = (versionId: string): void => {
    versionPreview.stop()
    if (switchProjectVersionWithAudioStop(versionId)) {
      setOpen(false)
    }
  }

  const handleStartRename = (version: ProjectVersion): void => {
    setEditingId(version.id)
    setEditingName(version.name)
  }

  const handleCommitRename = (versionId: string): void => {
    const trimmed = editingName.trim()
    if (trimmed) {
      renameProjectVersion(versionId, trimmed)
    }
    setEditingId(null)
  }

  const handleDelete = (version: ProjectVersion): void => {
    if (playingVersionId === version.id) {
      versionPreview.stop()
    }
    deleteProjectVersion(version.id)
  }

  return (
    <div className={styles.backdrop} onClick={handleClose} data-testid="version-list-modal">
      <div
        className={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-labelledby="version-list-title"
        data-ui-part="panel"
        onClick={(e) => e.stopPropagation()}
      >
        <div className={styles.header}>
          <span id="version-list-title" className={styles.title}>
            バージョン一覧（{normalized.versions.length}）
          </span>
          <div className={styles.headerActions}>
            <button
              type="button"
              className={`${styles.primaryBtn} ${styles.compactBtn}`}
              onClick={() => {
                versionPreview.stop()
                setCreateVersionOpen(true)
              }}
              data-testid="version-list-create-btn"
            >
              ＋ 新規バージョン
            </button>
            <button
              type="button"
              className={styles.compactBtn}
              onClick={handleClose}
              data-testid="version-list-close-btn"
            >
              閉じる
            </button>
          </div>
        </div>

        <div className={styles.body}>
          {sortedVersions.map((version) => {
            const isActive = version.id === normalized.activeVersionId
            const isPlaying = playingVersionId === version.id
            const totalTicks = Math.max(1, version.bars * TICKS_PER_BAR)
            const currentTick = Math.min(totalTicks, seekTicksById[version.id] ?? 0)
            const currentSec = ticksToSeconds(currentTick, version.bpm)
            const totalSec = ticksToSeconds(totalTicks, version.bpm)
            const noteCount = noteCountByVersionId.get(version.id) ?? 0
            const isEditing = editingId === version.id

            return (
              <div
                key={version.id}
                className={`${styles.versionCard} ${isActive ? styles.versionCardActive : ''}`}
                data-ui-part="card"
                data-ui-selected={isActive ? 'true' : undefined}
                data-testid={`version-card-${version.id}`}
              >
                <div className={styles.versionTopRow}>
                  <div className={styles.versionNameWrap}>
                    {isEditing ? (
                      <form
                        className={styles.renameForm}
                        onSubmit={(e) => {
                          e.preventDefault()
                          handleCommitRename(version.id)
                        }}
                      >
                        <input
                          ref={renameInputRef}
                          type="text"
                          className={styles.renameInput}
                          value={editingName}
                          onChange={(e) => setEditingName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape' && !isImeComposing(e)) {
                              e.stopPropagation()
                              setEditingId(null)
                            }
                          }}
                          data-testid={`version-rename-input-${version.id}`}
                        />
                        <button
                          type="submit"
                          className={`${styles.primaryBtn} ${styles.compactBtn}`}
                          disabled={!editingName.trim()}
                          data-testid={`version-rename-save-${version.id}`}
                        >
                          保存
                        </button>
                        <button
                          type="button"
                          className={styles.compactBtn}
                          onClick={() => setEditingId(null)}
                        >
                          取消
                        </button>
                      </form>
                    ) : (
                      <>
                        <span className={styles.versionName} title={version.name}>
                          {version.name}
                        </span>
                        {isActive && <span className={styles.activeBadge}>編集中</span>}
                      </>
                    )}
                  </div>

                  {!isEditing && (
                    <div className={styles.versionActions}>
                      {!isActive && (
                        <button
                          type="button"
                          className={`${styles.primaryBtn} ${styles.compactBtn}`}
                          onClick={() => handleSwitch(version.id)}
                          data-testid={`version-switch-${version.id}`}
                        >
                          切り替え
                        </button>
                      )}
                      <button
                        type="button"
                        className={styles.compactBtn}
                        onClick={() => handleStartRename(version)}
                        data-testid={`version-rename-${version.id}`}
                      >
                        名前変更
                      </button>
                      <button
                        type="button"
                        className={`${styles.dangerBtn} ${styles.compactBtn}`}
                        disabled={isActive}
                        title={
                          isActive
                            ? '現在開いているバージョンは削除できません'
                            : 'このバージョンを削除'
                        }
                        onClick={() => handleDelete(version)}
                        data-testid={`version-delete-${version.id}`}
                      >
                        削除
                      </button>
                    </div>
                  )}
                </div>

                <div className={styles.versionMeta}>
                  <span className={styles.metaMono}>
                    更新: {formatUpdatedAt(version.updatedAtMs)}
                  </span>
                  <span>BPM {version.bpm}</span>
                  <span>{version.bars}小節</span>
                  <span>{version.tracks.length}トラック</span>
                  <span>{noteCount}ノート</span>
                </div>

                <div className={styles.previewRow}>
                  <button
                    type="button"
                    className={`${styles.playBtn} ${isPlaying ? styles.playBtnActive : ''}`}
                    data-ui-active={isPlaying ? 'true' : undefined}
                    onClick={() => handleTogglePlay(version)}
                    data-testid={`version-play-${version.id}`}
                  >
                    {isPlaying ? '■ 停止' : '▶ 再生'}
                  </button>
                  <input
                    type="range"
                    className={styles.seekSlider}
                    min={0}
                    max={totalTicks}
                    step={PPQN / 4}
                    value={currentTick}
                    onChange={(e) => handleSeek(version, Number(e.target.value))}
                    aria-label={`${version.name}の再生位置`}
                    data-testid={`version-seek-${version.id}`}
                  />
                  <span className={styles.seekTime}>
                    {formatDurationSeconds(currentSec)} / {formatDurationSeconds(totalSec)}
                  </span>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
