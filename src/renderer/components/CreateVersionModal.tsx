import { useEffect, useRef, useState } from 'react'
import { ensureProjectVersions, getNextVersionName } from '@core/versions'
import { createProjectVersionWithAudioStop } from '../actions'
import { isImeComposing } from '../shortcuts'
import { projectStore, useProjectStore } from '../store/useProjectStore'
import styles from './VersionModals.module.css'

export function CreateVersionModal() {
  const open = useProjectStore((s) => s.createVersionModalOpen)
  const setOpen = useProjectStore((s) => s.setCreateVersionModalOpen)

  const [name, setName] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    const normalized = ensureProjectVersions(projectStore.getState().project)
    const suggested = getNextVersionName(normalized.versions)
    setName(suggested)
    requestAnimationFrame(() => {
      inputRef.current?.focus()
      inputRef.current?.select()
    })
  }, [open])

  if (!open) return null

  const trimmed = name.trim()

  const handleSubmit = (e: React.FormEvent): void => {
    e.preventDefault()
    if (!trimmed) return
    const created = createProjectVersionWithAudioStop(trimmed)
    if (created) {
      setOpen(false)
    }
  }

  return (
    <div
      className={`${styles.backdrop} ${styles.backdropTop}`}
      onClick={() => setOpen(false)}
      data-testid="create-version-modal"
    >
      <form
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-version-title"
        data-ui-part="panel"
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
      >
        <h2 id="create-version-title" className={styles.title}>
          新しいバージョンを作成
        </h2>
        <p className={styles.description}>
          現在の曲データを複製して新しいバージョンを作成し、そのまま切り替えられます。元のバージョンはそのまま残ります。
        </p>

        <label className={styles.field}>
          <span className={styles.fieldLabel}>バージョン名</span>
          <input
            ref={inputRef}
            type="text"
            className={styles.textInput}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && !isImeComposing(e)) {
                e.stopPropagation()
                setOpen(false)
              }
            }}
            placeholder="バージョン名を入力"
            data-testid="create-version-name-input"
          />
        </label>

        <div className={styles.dialogActions}>
          <button
            type="button"
            onClick={() => setOpen(false)}
            data-testid="create-version-cancel-btn"
          >
            キャンセル
          </button>
          <button
            type="submit"
            className={styles.primaryBtn}
            disabled={!trimmed}
            data-testid="create-version-confirm-btn"
          >
            作成して切り替え
          </button>
        </div>
      </form>
    </div>
  )
}
