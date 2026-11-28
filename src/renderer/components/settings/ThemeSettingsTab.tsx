import { useState } from 'react'
import { DEFAULT_THEME_PACK_ID } from '@core/types'
import { getDisplayOrderedPacks, reorderActivePacksByDisplayIndex } from '@packs/packOrder'
import { useProjectStore } from '../../store/useProjectStore'
import type { SettingsTabProps } from '../SettingsModal'
import styles from '../SettingsModal.module.css'

export function ThemeSettingsTab({ onRequestRestoreSamples }: SettingsTabProps) {
  const availableThemePacks = useProjectStore((s) => s.availableThemePacks)
  const activeThemePackIds = useProjectStore((s) => s.settings.activeThemePackIds)
  const updateSettings = useProjectStore((s) => s.updateSettings)
  const reloadThemePacks = useProjectStore((s) => s.reloadThemePacks)
  const restoreSamplePacks = useProjectStore((s) => s.restoreSamplePacks)
  const openFolder = useProjectStore((s) => s.openFolder)

  const [draggingIndex, setDraggingIndex] = useState<number | null>(null)
  const [dropTargetIndex, setDropTargetIndex] = useState<number | null>(null)

  const { active: activePacks, inactive: inactivePacks } = getDisplayOrderedPacks(
    availableThemePacks,
    activeThemePackIds
  )
  const movableActiveCount = activePacks.filter((p) => p.meta.id !== DEFAULT_THEME_PACK_ID).length

  const togglePack = (packId: string): void => {
    if (packId === DEFAULT_THEME_PACK_ID) return
    const next = activeThemePackIds.includes(packId)
      ? activeThemePackIds.filter((id) => id !== packId)
      : [...activeThemePackIds, packId]
    void updateSettings({ activeThemePackIds: next })
  }

  const handleDropOnActive = (toDisplayIndex: number): void => {
    if (draggingIndex !== null && draggingIndex !== toDisplayIndex) {
      const next = reorderActivePacksByDisplayIndex(
        activeThemePackIds,
        draggingIndex,
        toDisplayIndex,
        DEFAULT_THEME_PACK_ID
      )
      void updateSettings({ activeThemePackIds: next })
    }
    setDraggingIndex(null)
    setDropTargetIndex(null)
  }

  return (
    <div className={styles.body}>
      <p className={styles.hint}>
        標準ベーステーマ（Minimal
        Light）は常に有効です。ダークテーマや追加テーマを上に重ねて配色・フォント・Stage Mode
        の見た目を変更できます。
      </p>

      <div>
        <div className={styles.sectionLabel}>有効なパック（上が優先）</div>
        <div className={styles.packList} data-testid="theme-active-list">
          {activePacks.map((pack, displayIdx) => {
            const isPinnedBase = pack.meta.id === DEFAULT_THEME_PACK_ID
            const canDrag = !isPinnedBase && movableActiveCount > 1
            const isDragging = draggingIndex === displayIdx
            const isDropTarget =
              !isPinnedBase && dropTargetIndex === displayIdx && draggingIndex !== displayIdx

            return (
              <div
                key={pack.meta.id}
                draggable={canDrag}
                onDragStart={(e) => {
                  if (!canDrag) return
                  setDraggingIndex(displayIdx)
                  e.dataTransfer.effectAllowed = 'move'
                  e.dataTransfer.setData('text/plain', pack.meta.id)
                }}
                onDragOver={(e) => {
                  if (!canDrag || isPinnedBase) return
                  e.preventDefault()
                  e.dataTransfer.dropEffect = 'move'
                  if (dropTargetIndex !== displayIdx) {
                    setDropTargetIndex(displayIdx)
                  }
                }}
                onDrop={(e) => {
                  if (isPinnedBase) return
                  e.preventDefault()
                  handleDropOnActive(displayIdx)
                }}
                onDragEnd={() => {
                  setDraggingIndex(null)
                  setDropTargetIndex(null)
                }}
                className={[
                  styles.packRow,
                  styles.packRowActive,
                  canDrag ? styles.packRowDraggable : '',
                  isDragging ? styles.packRowDragging : '',
                  isDropTarget ? styles.packRowDropTarget : ''
                ].join(' ')}
                data-testid={`theme-item-${pack.meta.id}`}
              >
                <div className={styles.packLeft}>
                  <span
                    className={styles.dragHandle}
                    aria-hidden="true"
                    title={canDrag ? 'ドラッグして優先順位を変更' : undefined}
                  >
                    {isPinnedBase ? '●' : '⋮⋮'}
                  </span>
                  <div className={styles.packInfo}>
                    <div className={styles.packTitleRow}>
                      <span className={styles.packName}>{pack.meta.name}</span>
                      {isPinnedBase && <span className={styles.baseBadge}>標準ベース</span>}
                    </div>
                    <span className={styles.packDesc}>{pack.meta.description}</span>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={true}
                  aria-label={`${pack.meta.name} を無効にする`}
                  disabled={isPinnedBase}
                  className={`${styles.switch} ${styles.switchOn}`}
                  onClick={() => togglePack(pack.meta.id)}
                  data-testid={`theme-toggle-${pack.meta.id}`}
                >
                  <span className={styles.switchThumb} />
                </button>
              </div>
            )
          })}
        </div>
      </div>

      {inactivePacks.length > 0 && (
        <div>
          <div className={styles.sectionLabel}>未使用のパック</div>
          <div className={styles.packList} data-testid="theme-inactive-list">
            {inactivePacks.map((pack) => (
              <div
                key={pack.meta.id}
                className={styles.packRow}
                data-testid={`theme-item-${pack.meta.id}`}
              >
                <div className={styles.packLeft}>
                  <div className={styles.packInfo}>
                    <span className={styles.packName}>{pack.meta.name}</span>
                    <span className={styles.packDesc}>{pack.meta.description}</span>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={false}
                  aria-label={`${pack.meta.name} を有効にする`}
                  className={styles.switch}
                  onClick={() => togglePack(pack.meta.id)}
                  data-testid={`theme-toggle-${pack.meta.id}`}
                >
                  <span className={styles.switchThumb} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className={styles.rowActions}>
        <button type="button" onClick={() => void openFolder('themes')}>
          テーマフォルダを開く
        </button>
        <button type="button" onClick={() => void reloadThemePacks()}>
          再読み込み
        </button>
        <button
          type="button"
          onClick={() =>
            onRequestRestoreSamples
              ? onRequestRestoreSamples('themes')
              : void restoreSamplePacks('themes')
          }
          data-testid="theme-restore-samples-btn"
        >
          サンプルを再生成
        </button>
      </div>
    </div>
  )
}
