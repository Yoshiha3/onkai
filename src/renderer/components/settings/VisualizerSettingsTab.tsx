import { resolveVisualizerThemeIssues } from '@packs/packMerger'
import { defaultVisualizerRegistry } from '@visualizers/VisualizerRegistry'
import { useProjectStore } from '../../store/useProjectStore'
import styles from '../SettingsModal.module.css'

export function VisualizerSettingsTab() {
  const visualizerRendererId = useProjectStore((s) => s.settings.visualizerRendererId)
  const activeThemePackIds = useProjectStore((s) => s.settings.activeThemePackIds)
  const availableThemePacks = useProjectStore((s) => s.availableThemePacks)
  const updateSettings = useProjectStore((s) => s.updateSettings)

  const renderers = defaultVisualizerRegistry.list()
  const activeRenderer = defaultVisualizerRegistry.get(visualizerRendererId)
  const themeIssues = resolveVisualizerThemeIssues(
    activeRenderer.requiredThemePackIds,
    availableThemePacks,
    activeThemePackIds
  )
  const hasDisabledIssue = themeIssues.some((issue) => issue.reason === 'disabled')

  return (
    <div className={styles.body}>
      <p className={styles.hint}>
        Stage Mode
        で使用するビジュアライザを選択します。テーマパックとは独立して組み合わせることができ、対応テーマを持つビジュアライザは切り替え時に対応するテーマを自動で有効・無効にします。
      </p>

      <div>
        <div className={styles.sectionLabel}>ビジュアライザの種類</div>
        <div className={styles.packList} role="radiogroup" aria-label="ビジュアライザの種類">
          {renderers.map((renderer) => {
            const selected = activeRenderer.id === renderer.id
            const requiredIds = renderer.requiredThemePackIds ?? []
            return (
              <button
                key={renderer.id}
                type="button"
                role="radio"
                aria-checked={selected}
                className={`${styles.choiceCard} ${selected ? styles.choiceCardSelected : ''}`}
                onClick={() => void updateSettings({ visualizerRendererId: renderer.id })}
                data-testid={`visualizer-option-${renderer.id}`}
              >
                <span
                  className={`${styles.checkCircle} ${selected ? styles.checkCircleSelected : ''}`}
                  aria-hidden="true"
                >
                  ✓
                </span>
                <div className={styles.packInfo}>
                  <div className={styles.packTitleRow}>
                    <span className={styles.packName}>{renderer.name}</span>
                    {requiredIds.length > 0 && (
                      <span className={styles.baseBadge}>対応テーマ: {requiredIds.join(', ')}</span>
                    )}
                  </div>
                  <span className={styles.packDesc}>{renderer.description}</span>
                </div>
              </button>
            )
          })}
        </div>
      </div>

      {themeIssues.length > 0 && (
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
              onClick={() => void updateSettings({ visualizerRendererId: activeRenderer.id })}
              data-testid="visualizer-enable-required-themes-btn"
            >
              対応テーマを有効にする
            </button>
          )}
        </div>
      )}
    </div>
  )
}
