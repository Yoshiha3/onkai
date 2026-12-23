import { useEffect, useState, type ComponentType } from 'react'
import type { SamplePackKind } from '@platform/types'
import type { SettingsTabId } from '../store/types'
import { useProjectStore } from '../store/useProjectStore'
import { EditorSettingsTab } from './settings/EditorSettingsTab'
import { SoundPacksSettingsTab } from './settings/SoundPacksSettingsTab'
import { StorageSettingsTab } from './settings/StorageSettingsTab'
import { ThemeSettingsTab } from './settings/ThemeSettingsTab'
import { UpdateSettingsTab } from './settings/UpdateSettingsTab'
import { VisualizerSettingsTab } from './settings/VisualizerSettingsTab'
import styles from './SettingsModal.module.css'
import confirmStyles from './UnsavedChangesModal.module.css'

export interface SettingsTabProps {
  onRequestRestoreSamples?: (kind: SamplePackKind) => void
}

interface SettingsTabDef {
  readonly id: SettingsTabId
  readonly label: string
  readonly testId: string
  readonly component: ComponentType<SettingsTabProps>
}

const RESTORE_SAMPLE_CONFIRM_COPY: Record<
  SamplePackKind,
  { readonly title: string; readonly message: string }
> = {
  themes: {
    title: 'サンプルテーマを再生成しますか？',
    message:
      'themes/sample-theme/ フォルダを削除して初期状態のサンプルテーマを再生成します。直接編集していた内容は上書きされます（別名の自作テーマには影響しません）。'
  },
  sounds: {
    title: 'サンプル音源を再生成しますか？',
    message:
      'sounds/sample-sound/ フォルダを削除して初期状態のサンプル音源を再生成します。直接編集していた内容は上書きされます（別名の自作音源には影響しません）。'
  },
  visualizers: {
    title: 'サンプルビジュアライザを再生成しますか？',
    message:
      'visualizers/sample-visualizer/ フォルダを削除して初期状態のサンプルビジュアライザを再生成します。直接編集していた内容は上書きされます（別名の自作ビジュアライザには影響しません）。'
  }
}

/**
 * Single source of truth for settings tabs.
 * Adding a new tab only requires appending an entry to this array.
 */
export const SETTINGS_TABS = [
  { id: 'themes', label: 'テーマ', testId: 'tab-themes', component: ThemeSettingsTab },
  {
    id: 'visualizer',
    label: 'ビジュアライザ',
    testId: 'tab-visualizer',
    component: VisualizerSettingsTab
  },
  { id: 'sounds', label: '音源パック', testId: 'tab-sounds', component: SoundPacksSettingsTab },
  { id: 'editor', label: 'エディタ', testId: 'tab-editor', component: EditorSettingsTab },
  { id: 'storage', label: '保存先フォルダ', testId: 'tab-storage', component: StorageSettingsTab },
  { id: 'update', label: 'アップデート', testId: 'tab-update', component: UpdateSettingsTab }
] as const satisfies readonly SettingsTabDef[]

export type { SettingsTabId }

export function SettingsModal() {
  const open = useProjectStore((s) => s.settingsOpen)
  const initialTab = useProjectStore((s) => s.settingsInitialTab)
  const setSettingsOpen = useProjectStore((s) => s.setSettingsOpen)
  const restoreSamplePacks = useProjectStore((s) => s.restoreSamplePacks)
  const [activeTabId, setActiveTabId] = useState<SettingsTabId>(SETTINGS_TABS[0].id)
  const [pendingRestoreKind, setPendingRestoreKind] = useState<SamplePackKind | null>(null)

  useEffect(() => {
    if (!open) {
      setPendingRestoreKind(null)
      return
    }
    if (initialTab && SETTINGS_TABS.some((t) => t.id === initialTab)) {
      setActiveTabId(initialTab)
    }
  }, [open, initialTab])

  useEffect(() => {
    if (!pendingRestoreKind) return
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        setPendingRestoreKind(null)
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [pendingRestoreKind])

  if (!open) return null

  const activeTab = SETTINGS_TABS.find((t) => t.id === activeTabId) ?? SETTINGS_TABS[0]
  const ActiveTabComponent = activeTab.component
  const confirmCopy = pendingRestoreKind ? RESTORE_SAMPLE_CONFIRM_COPY[pendingRestoreKind] : null

  const handleConfirmRestore = (): void => {
    if (!pendingRestoreKind) return
    const kind = pendingRestoreKind
    setPendingRestoreKind(null)
    void restoreSamplePacks(kind)
  }

  return (
    <div
      className={styles.backdrop}
      onClick={() => setSettingsOpen(false)}
      data-testid="settings-modal"
    >
      <div
        className={styles.modal}
        onClick={(e) => e.stopPropagation()}
        data-ui-part="panel"
        data-testid="settings-modal-dialog"
      >
        <div className={styles.header}>
          <span className={styles.title}>設定</span>
          <button
            type="button"
            onClick={() => setSettingsOpen(false)}
            data-testid="settings-close-btn"
          >
            閉じる
          </button>
        </div>

        <div className={styles.tabs}>
          {SETTINGS_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`${styles.tabBtn} ${activeTab.id === tab.id ? styles.tabActive : ''}`}
              onClick={() => setActiveTabId(tab.id)}
              data-ui-unstyled="true"
              data-ui-active={activeTab.id === tab.id ? 'true' : undefined}
              data-testid={tab.testId}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <ActiveTabComponent onRequestRestoreSamples={setPendingRestoreKind} />
      </div>

      {confirmCopy && (
        <div
          className={confirmStyles.backdrop}
          onClick={(e) => {
            e.stopPropagation()
            setPendingRestoreKind(null)
          }}
          data-testid="restore-samples-modal"
        >
          <div
            className={confirmStyles.dialog}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="restore-samples-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="restore-samples-modal-title" className={confirmStyles.title}>
              {confirmCopy.title}
            </h2>
            <p className={confirmStyles.message}>{confirmCopy.message}</p>
            <div className={confirmStyles.actions}>
              <button
                type="button"
                className={confirmStyles.cancelBtn}
                onClick={() => setPendingRestoreKind(null)}
                data-testid="restore-samples-cancel-btn"
              >
                キャンセル
              </button>
              <button
                type="button"
                className={confirmStyles.discardBtn}
                onClick={handleConfirmRestore}
                data-testid="restore-samples-confirm-btn"
              >
                再生成する
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
