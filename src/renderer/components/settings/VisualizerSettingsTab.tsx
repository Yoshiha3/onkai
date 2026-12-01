import { resolveVisualizerPack, resolveVisualizerThemeIssues } from '@packs/packMerger'
import { useProjectStore } from '../../store/useProjectStore'
import type { SettingsTabProps } from '../SettingsModal'
import styles from '../SettingsModal.module.css'
import { ChoiceCard, PackFolderActions } from './SettingsControls'

export function VisualizerSettingsTab({ onRequestRestoreSamples }: SettingsTabProps) {
  const visualizerRendererId = useProjectStore((s) => s.settings.visualizerRendererId)
  const activeThemePackIds = useProjectStore((s) => s.settings.activeThemePackIds)
  const availableThemePacks = useProjectStore((s) => s.availableThemePacks)
  const availableVisualizerPacks = useProjectStore((s) => s.availableVisualizerPacks)
  const updateSettings = useProjectStore((s) => s.updateSettings)
  const reloadVisualizerPacks = useProjectStore((s) => s.reloadVisualizerPacks)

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
            const hasBadges =
              pack.source === 'user' || pack.context === 'canvas' || requiredIds.length > 0
            return (
              <ChoiceCard
                key={pack.meta.id}
                selected={selected}
                title={pack.meta.name}
                description={pack.meta.description}
                badges={
                  hasBadges ? (
                    <>
                      {pack.source === 'user' && <span className={styles.baseBadge}>カスタム</span>}
                      {pack.context === 'canvas' && (
                        <span className={styles.baseBadge}>WebGL / Canvas</span>
                      )}
                      {requiredIds.length > 0 && (
                        <span className={styles.baseBadge}>
                          対応テーマ: {requiredIds.join(', ')}
                        </span>
                      )}
                    </>
                  ) : undefined
                }
                onClick={() => void updateSettings({ visualizerRendererId: pack.meta.id })}
                testId={`visualizer-option-${pack.meta.id}`}
              />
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

      <PackFolderActions
        kind="visualizers"
        folderLabel="ビジュアライザフォルダを開く"
        onReload={reloadVisualizerPacks}
        onRequestRestoreSamples={onRequestRestoreSamples}
        openFolderTestId="visualizer-open-folder-btn"
        reloadTestId="visualizer-reload-btn"
        restoreTestId="visualizer-restore-samples-btn"
      />
    </div>
  )
}
