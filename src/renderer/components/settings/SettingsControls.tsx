import type { ReactNode } from 'react'
import type { SamplePackKind } from '@platform/types'
import { useProjectStore } from '../../store/useProjectStore'
import styles from '../SettingsModal.module.css'

export interface ToggleSwitchProps {
  checked: boolean
  disabled?: boolean
  ariaLabel: string
  onClick: () => void
  testId?: string
}

export function ToggleSwitch({ checked, disabled, ariaLabel, onClick, testId }: ToggleSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      className={`${styles.switch} ${checked ? styles.switchOn : ''}`}
      onClick={onClick}
      data-ui-unstyled="true"
      data-testid={testId}
    >
      <span className={styles.switchThumb} />
    </button>
  )
}

export interface ChoiceCardProps {
  selected: boolean
  title: string
  description: string
  badges?: ReactNode
  onClick: () => void
  testId?: string
}

export function ChoiceCard({
  selected,
  title,
  description,
  badges,
  onClick,
  testId
}: ChoiceCardProps) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      className={`${styles.choiceCard} ${selected ? styles.choiceCardSelected : ''}`}
      onClick={onClick}
      data-ui-unstyled="true"
      data-ui-part="card"
      data-ui-selected={selected ? 'true' : undefined}
      data-testid={testId}
    >
      <span
        className={`${styles.checkCircle} ${selected ? styles.checkCircleSelected : ''}`}
        aria-hidden="true"
      >
        ✓
      </span>
      <div className={styles.packInfo}>
        {badges ? (
          <div className={styles.packTitleRow}>
            <span className={styles.packName}>{title}</span>
            {badges}
          </div>
        ) : (
          <span className={styles.packName}>{title}</span>
        )}
        <span className={styles.packDesc}>{description}</span>
      </div>
    </button>
  )
}

export interface PackFolderActionsProps {
  kind: SamplePackKind
  folderLabel: string
  onReload: () => Promise<void>
  onRequestRestoreSamples?: (kind: SamplePackKind) => void
  openFolderTestId?: string
  reloadTestId?: string
  restoreTestId?: string
}

export function PackFolderActions({
  kind,
  folderLabel,
  onReload,
  onRequestRestoreSamples,
  openFolderTestId,
  reloadTestId,
  restoreTestId
}: PackFolderActionsProps) {
  const openFolder = useProjectStore((s) => s.openFolder)
  const restoreSamplePacks = useProjectStore((s) => s.restoreSamplePacks)

  return (
    <div className={styles.rowActions}>
      <button type="button" onClick={() => void openFolder(kind)} data-testid={openFolderTestId}>
        {folderLabel}
      </button>
      <button type="button" onClick={() => void onReload()} data-testid={reloadTestId}>
        再読み込み
      </button>
      <button
        type="button"
        onClick={() =>
          onRequestRestoreSamples ? onRequestRestoreSamples(kind) : void restoreSamplePacks(kind)
        }
        data-testid={restoreTestId}
      >
        サンプルを再生成
      </button>
    </div>
  )
}
