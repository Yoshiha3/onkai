import { DEFAULT_SOUND_PACK_ID, type SoundPack } from '@core/types'
import { getSoundPackCategory, type SoundPackCategory } from '@packs/packMerger'
import { useProjectStore } from '../../store/useProjectStore'
import styles from '../SettingsModal.module.css'

const SOUND_CATEGORY_SECTIONS: readonly {
  readonly id: SoundPackCategory
  readonly label: string
}[] = [
  { id: 'both', label: 'シンセ・ドラム' },
  { id: 'synth', label: 'シンセ' },
  { id: 'drum', label: 'ドラム' }
]

export function SoundPacksSettingsTab() {
  const availableSoundPacks = useProjectStore((s) => s.availableSoundPacks)
  const activeSoundPackIds = useProjectStore((s) => s.settings.activeSoundPackIds)
  const updateSettings = useProjectStore((s) => s.updateSettings)
  const reloadSoundPacks = useProjectStore((s) => s.reloadSoundPacks)
  const openFolder = useProjectStore((s) => s.openFolder)

  const activeSet = new Set(activeSoundPackIds)

  const togglePack = (packId: string): void => {
    if (packId === DEFAULT_SOUND_PACK_ID) return
    const next = activeSet.has(packId)
      ? activeSoundPackIds.filter((id) => id !== packId)
      : [...activeSoundPackIds, packId]
    void updateSettings({ activeSoundPackIds: next })
  }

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
        className={`${styles.packRow} ${isActive ? styles.packRowActive : ''}`}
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
        <button
          type="button"
          role="switch"
          aria-checked={isActive}
          aria-label={`${pack.meta.name} を${isActive ? '無効' : '有効'}にする`}
          disabled={isPinnedBase}
          className={`${styles.switch} ${isActive ? styles.switchOn : ''}`}
          onClick={() => togglePack(pack.meta.id)}
          data-testid={`sound-toggle-${pack.meta.id}`}
        >
          <span className={styles.switchThumb} />
        </button>
      </div>
    )
  }

  return (
    <div className={styles.body}>
      <p className={styles.hint}>
        有効化した音源パックの音色をトラックの音色メニューから選択できます（標準ベースは常に有効・上書きなし）。
      </p>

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
      </div>
    </div>
  )
}
