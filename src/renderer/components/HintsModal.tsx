import { formatNoteDrawKeyLabel } from '@core/types'
import { formatShortcut } from '../shortcuts'
import { useProjectStore } from '../store/useProjectStore'
import styles from './VersionModals.module.css'

export function HintsModal() {
  const open = useProjectStore((s) => s.hintsModalOpen)
  const setOpen = useProjectStore((s) => s.setHintsModalOpen)
  const noteInputMode = useProjectStore((s) => s.settings.noteInputMode)
  const noteDrawKey = useProjectStore((s) => s.settings.noteDrawKey)

  if (!open) return null

  const noteInputHint =
    noteInputMode === 'key'
      ? `${formatNoteDrawKeyLabel(noteDrawKey)}キー押下・ドラッグ`
      : '左クリック / ドラッグ'

  const pianoRollHints = [
    { label: 'ノーツを配置・長さ調整', key: noteInputHint },
    { label: 'ノーツを削除', key: '右クリック' },
    { label: '範囲選択', key: 'Shift + ドラッグ' },
    { label: '選択解除', key: formatShortcut('clear-note-selection') },
    { label: 'トラック内の全ノーツを選択', key: formatShortcut('select-all-notes') },
    {
      label: '選択ノーツを半音移調',
      key: `${formatShortcut('transpose-up-semitone')} / ${formatShortcut('transpose-down-semitone')}`
    },
    {
      label: '選択ノーツを1オクターブ移調',
      key: `${formatShortcut('transpose-up-octave')} / ${formatShortcut('transpose-down-octave')}`
    },
    {
      label: 'コピー / ペースト',
      key: `${formatShortcut('copy-notes')} / ${formatShortcut('paste-notes')}`
    },
    { label: '選択ノーツを削除', key: 'Delete / Backspace' },
    { label: '横方向ズーム', key: 'ピンチイン・アウト / フッター - +' }
  ]

  const generalHints = [
    { label: '再生 / 一時停止', key: formatShortcut('toggle-play-pause') },
    {
      label: '元に戻す / やり直し',
      key: `${formatShortcut('undo')} / ${formatShortcut('redo')}`
    },
    { label: '保存', key: formatShortcut('save-project') },
    { label: '別名で保存', key: formatShortcut('save-project-as') },
    { label: '新規プロジェクト', key: formatShortcut('new-project') }
  ]

  return (
    <div className={styles.backdrop} onClick={() => setOpen(false)} data-testid="hints-modal">
      <div
        className={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-labelledby="hints-modal-title"
        data-ui-part="panel"
        onClick={(e) => e.stopPropagation()}
      >
        <div className={styles.header}>
          <span id="hints-modal-title" className={styles.title}>
            操作ヒント・ショートカット
          </span>
          <button
            type="button"
            className={styles.compactBtn}
            onClick={() => setOpen(false)}
            data-testid="hints-close-btn"
          >
            閉じる
          </button>
        </div>

        <div className={styles.body}>
          <section className={styles.hintSection}>
            <div className={styles.hintSectionTitle}>ピアノロール</div>
            <div className={styles.hintList}>
              {pianoRollHints.map((item) => (
                <div key={item.label} className={styles.hintRow}>
                  <span className={styles.hintLabel}>{item.label}</span>
                  <span className={styles.hintKey}>{item.key}</span>
                </div>
              ))}
            </div>
          </section>

          <section className={styles.hintSection}>
            <div className={styles.hintSectionTitle}>共通操作</div>
            <div className={styles.hintList}>
              {generalHints.map((item) => (
                <div key={item.label} className={styles.hintRow}>
                  <span className={styles.hintLabel}>{item.label}</span>
                  <span className={styles.hintKey}>{item.key}</span>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}
