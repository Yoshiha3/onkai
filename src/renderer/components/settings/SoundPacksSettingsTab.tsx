import { DEFAULT_SOUND_PACK_ID, type SoundPack } from '@core/types'
import { getSoundPackCategory, type SoundPackCategory } from '@packs/packMerger'
import { useProjectStore } from '../../store/useProjectStore'
import type { SettingsTabProps } from '../SettingsModal'
import styles from '../SettingsModal.module.css'

const SOUND_CATEGORY_SECTIONS: readonly {
  readonly id: SoundPackCategory
  readonly label: string
}[] = [
  { id: 'both', label: 'シンセ・ドラム' },
  { id: 'synth', label: 'シンセ' },
  { id: 'drum', label: 'ドラム' }
]

export function SoundPacksSettingsTab({ onRequestRestoreSamples }: SettingsTabProps) {
  const viewMode = useProjectStore((s) => s.viewMode)
  const projectTitle = useProjectStore((s) => s.project.title)
  const availableSoundPacks = useProjectStore((s) => s.availableSoundPacks)
  const activeSoundPackIds = useProjectStore((s) => s.mergedSounds.activeSoundPackIds)
  const missingSoundPacks = useProjectStore((s) => s.mergedSounds.missingSoundPacks)
  const toggleProjectSoundPack = useProjectStore((s) => s.toggleProjectSoundPack)
  const reloadSoundPacks = useProjectStore((s) => s.reloadSoundPacks)
  const restoreSamplePacks = useProjectStore((s) => s.restoreSamplePacks)
  const openFolder = useProjectStore((s) => s.openFolder)

  const isProjectOpen = viewMode !== 'home'
  const activeSet = new Set(activeSoundPackIds)

  const grouped = SOUND_CATEGORY_SECTIONS.map((section) => {
    const packs = availableSoundPacks
      .filter((p) => getSoundPackCategory(p) === section.id)
      .sort((a, b) => {
        if (a.meta.id === DEFAULT_SOUND_PACK_ID) return -1
        if (b.meta.id === DEFAULT_SOUND_PACK_ID) return 1
        return a.meta.name.localeCompare(b.meta.name)
      })
    return { ...section, packs }
  }).filter((g) => g.packs.length > 0)

  const renderPackRow = (pack: SoundPack) => {
    const isPinnedBase = pack.meta.id === DEFAULT_SOUND_PACK_ID
    const isActive = isPinnedBase || activeSet.has(pack.meta.id)

    return (
      <div
        key={pack.meta.id}
        className={`${styles.packRow} ${isProjectOpen && isActive ? styles.packRowActive : ''}`}
        data-testid={`sound-item-${pack.meta.id}`}
      >
        <div className={styles.packLeft}>
          <div className={styles.packInfo}>
            <div className={styles.packTitleRow}>
              <span className={styles.packName}>{pack.meta.name}</span>
              {isPinnedBase && <span className={styles.baseBadge}>標準ベース</span>}
            </div>
            <span className={styles.packDesc}>{pack.meta.description}</span>
          </div>
        </div>
        {isProjectOpen && (
          <button
            type="button"
            role="switch"
            aria-checked={isActive}
            aria-label={`${pack.meta.name} を${isActive ? '無効' : '有効'}にする`}
            disabled={isPinnedBase}
            className={`${styles.switch} ${isActive ? styles.switchOn : ''}`}
            onClick={() => toggleProjectSoundPack(pack.meta.id)}
            data-testid={`sound-toggle-${pack.meta.id}`}
          >
            <span className={styles.switchThumb} />
          </button>
        )}
      </div>
    )
  }

  return (
    <div className={styles.body}>
      <p className={styles.hint} data-testid="sound-packs-scope-hint">
        {isProjectOpen
          ? `この設定は現在の曲（「${projectTitle}」）にのみ適用されます。有効化した音源パックの音色をトラックの音色メニューから選択できます（標準ベースは常に有効・上書きなし）。`
          : '音源パックは曲ごとに設定します。曲を開いた状態で設定画面を開くと、その曲で使うパックを有効化できます。'}
      </p>

      {isProjectOpen && missingSoundPacks.length > 0 && (
        <div data-testid="settings-missing-sound-packs">
          <div className={styles.sectionLabel}>不足しているパック（該当トラックは無音）</div>
          <div className={styles.packList}>
            {missingSoundPacks.map((ref) => (
              <div key={ref.id} className={styles.packRow}>
                <div className={styles.packLeft}>
                  <div className={styles.packInfo}>
                    <span className={styles.packName}>
                      {ref.name ? `${ref.name} (${ref.id})` : ref.id}
                    </span>
                    <span className={styles.packDesc}>
                      音源フォルダに配置して「再読み込み」すると元の音色が復元されます。
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {grouped.map((section) => (
        <div key={section.id}>
          <div className={styles.sectionLabel}>{section.label}</div>
          <div className={styles.packList} data-testid={`sound-group-${section.id}`}>
            {section.packs.map(renderPackRow)}
          </div>
        </div>
      ))}

      <div className={styles.rowActions}>
        <button type="button" onClick={() => void openFolder('sounds')}>
          音源フォルダを開く
        </button>
        <button type="button" onClick={() => void reloadSoundPacks()}>
          再読み込み
        </button>
        <button
          type="button"
          onClick={() =>
            onRequestRestoreSamples
              ? onRequestRestoreSamples('sounds')
              : void restoreSamplePacks('sounds')
          }
          data-testid="sound-restore-samples-btn"
        >
          サンプルを再生成
        </button>
      </div>
    </div>
  )
}
