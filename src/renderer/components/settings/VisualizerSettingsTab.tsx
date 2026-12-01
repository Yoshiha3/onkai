import { resolveVisualizerPack, resolveVisualizerThemeIssues } from '@packs/packMerger'
import { useProjectStore } from '../../store/useProjectStore'
import type { SettingsTabProps } from '../SettingsModal'
import styles from '../SettingsModal.module.css'

export function VisualizerSettingsTab({ onRequestRestoreSamples }: SettingsTabProps) {
  const visualizerRendererId = useProjectStore((s) => s.settings.visualizerRendererId)
  const activeThemePackIds = useProjectStore((s) => s.settings.activeThemePackIds)
  const availableThemePacks = useProjectStore((s) => s.availableThemePacks)
  const availableVisualizerPacks = useProjectStore((s) => s.availableVisualizerPacks)
  const updateSettings = useProjectStore((s) => s.updateSettings)
  const reloadVisualizerPacks = useProjectStore((s) => s.reloadVisualizerPacks)
  const restoreSamplePacks = useProjectStore((s) => s.restoreSamplePacks)
  const openFolder = useProjectStore((s) => s.openFolder)

  const activePack = resolveVisualizerPack(availableVisualizerPacks, visualizerRendererId)
  const themeIssues = resolveVisualizerThemeIssues(
    activePack?.requiredThemePackIds,
    availableThemePacks,
    activeThemePackIds
  )
  const hasDisabledIssue = themeIssues.some((issue) => issue.reason === 'disabled')

  return (
    <div className={styles.body}>
      <p className={styles.hint}>
        Stage Mode
        で使用するビジュアライザパックを選択します。ビジュアライザは隔離されたサンドボックス内で実行され、対応テーマを持つパックは切り替え時に自動で有効・無効にします。
      </p>

      <div>
        <div className={styles.sectionLabel}>ビジュアライザパック</div>
        <div className={styles.packList} role="radiogroup" aria-label="ビジュアライザの種類">
          {availableVisualizerPacks.map((pack) => {
            const selected = activePack?.meta.id === pack.meta.id
            const requiredIds = pack.requiredThemePackIds
            return (
              <button
                key={pack.meta.id}
                type="button"
                role="radio"
                aria-checked={selected}
                className={`${styles.choiceCard} ${selected ? styles.choiceCardSelected : ''}`}
                onClick={() => void updateSettings({ visualizerRendererId: pack.meta.id })}
                data-testid={`visualizer-option-${pack.meta.id}`}
              >
                <span
                  className={`${styles.checkCircle} ${selected ? styles.checkCircleSelected : ''}`}
                  aria-hidden="true"
                >
                  ✓
                </span>
                <div className={styles.packInfo}>
                  <div className={styles.packTitleRow}>
                    <span className={styles.packName}>{pack.meta.name}</span>
                    {pack.source === 'user' && <span className={styles.baseBadge}>カスタム</span>}
                    {pack.context === 'canvas' && (
                      <span className={styles.baseBadge}>WebGL / Canvas</span>
                    )}
                    {requiredIds.length > 0 && (
                      <span className={styles.baseBadge}>対応テーマ: {requiredIds.join(', ')}</span>
                    )}
                  </div>
                  <span className={styles.packDesc}>{pack.meta.description}</span>
                </div>
              </button>
            )
          })}
        </div>
      </div>

      {themeIssues.length > 0 && activePack && (
        <div
          className={styles.warningBox}
          role="alert"
          data-testid="visualizer-theme-issues-warning"
        >
          <div className={styles.warningText}>
            対応するテーマパック（
            {themeIssues
              .map(
                (i) =>
                  `${i.packName ?? i.packId}${i.reason === 'missing' ? '（未インストール）' : '（無効）'}`
              )
              .join('、')}
            ）が有効でないため、描画が意図した通りに動かない場合があります。
          </div>
          {hasDisabledIssue && (
            <button
              type="button"
              onClick={() => void updateSettings({ visualizerRendererId: activePack.meta.id })}
              data-testid="visualizer-enable-required-themes-btn"
            >
              対応テーマを有効にする
            </button>
          )}
        </div>
      )}

      <div className={styles.rowActions}>
        <button
          type="button"
          onClick={() => void openFolder('visualizers')}
          data-testid="visualizer-open-folder-btn"
        >
          ビジュアライザフォルダを開く
        </button>
        <button
          type="button"
          onClick={() => void reloadVisualizerPacks()}
          data-testid="visualizer-reload-btn"
        >
          再読み込み
        </button>
        <button
          type="button"
          onClick={() =>
            onRequestRestoreSamples
              ? onRequestRestoreSamples('visualizers')
              : void restoreSamplePacks('visualizers')
          }
          data-testid="visualizer-restore-samples-btn"
        >
          サンプルを再生成
        </button>
      </div>
    </div>
  )
}
