import type { UpdateMode } from '@platform/updater'
import { requestApplyUpdate } from '../../actions'
import { useProjectStore } from '../../store/useProjectStore'
import styles from '../SettingsModal.module.css'

const UPDATE_MODE_META: Record<UpdateMode, { readonly label: string; readonly desc: string }> = {
  auto: {
    label: '自動アップデート',
    desc: 'アプリ内でダウンロードし、再起動するだけで最新バージョンへ更新できます。'
  },
  assisted: {
    label: 'ダウンロード支援',
    desc: 'この環境向けの最新ファイルをアプリ内でダウンロードし、自動で開きます。'
  },
  manual: {
    label: '手動アップデート',
    desc: '新バージョンの確認後、GitHub リリースページからインストーラーを取得します。'
  },
  unsupported: {
    label: '開発ビルド',
    desc: 'パッケージ化されたリリース版アプリでのみアプリ内アップデートを利用できます。'
  }
}

function formatPlatformLabel(platform: string, arch: string): string {
  const osLabel =
    platform === 'darwin'
      ? 'macOS'
      : platform === 'win32'
        ? 'Windows'
        : platform === 'linux'
          ? 'Linux'
          : platform || 'Unknown'
  return arch ? `${osLabel} (${arch})` : osLabel
}

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B'
  const mb = bytes / (1024 * 1024)
  if (mb >= 1) return `${mb.toFixed(1)} MB`
  const kb = bytes / 1024
  return `${kb.toFixed(0)} KB`
}

function formatCheckedAt(timestampMs: number): string {
  const d = new Date(timestampMs)
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${hh}:${mm}`
}

export function UpdateSettingsTab() {
  const updateState = useProjectStore((s) => s.updateState)
  const autoCheckUpdates = useProjectStore((s) => s.settings.autoCheckUpdates)
  const updateSettings = useProjectStore((s) => s.updateSettings)
  const checkForUpdates = useProjectStore((s) => s.checkForUpdates)
  const downloadUpdate = useProjectStore((s) => s.downloadUpdate)
  const cancelUpdateDownload = useProjectStore((s) => s.cancelUpdateDownload)
  const openReleasePage = useProjectStore((s) => s.openReleasePage)

  const modeMeta = UPDATE_MODE_META[updateState.mode]
  const canCheck = updateState.mode !== 'unsupported'
  const canDownload =
    updateState.mode === 'auto' ||
    (updateState.mode === 'assisted' && Boolean(updateState.assetName))
  const applyLabel =
    updateState.mode === 'auto'
      ? '再起動してアップデート'
      : updateState.platform === 'win32'
        ? 'ダウンロード先フォルダを開く'
        : 'インストーラー (.dmg) を開く'

  const handleToggleAutoCheck = (): void => {
    void updateSettings({ autoCheckUpdates: !autoCheckUpdates })
  }

  return (
    <div className={styles.body} data-testid="update-settings-tab">
      <div>
        <div className={styles.sectionLabel}>バージョン情報</div>
        <div className={styles.packRow}>
          <div className={styles.packInfo}>
            <div className={styles.packTitleRow}>
              <span className={styles.packName} data-testid="update-current-version">
                Onkai {updateState.currentVersion ? `v${updateState.currentVersion}` : '—'}
              </span>
              <span className={styles.baseBadge} data-testid="update-mode-badge">
                {modeMeta.label}
              </span>
            </div>
            <span className={styles.packDesc}>
              {formatPlatformLabel(updateState.platform, updateState.arch)} — {modeMeta.desc}
            </span>
          </div>
        </div>
      </div>

      <div>
        <div className={styles.sectionLabel}>アップデート状況</div>
        <div className={styles.updateCard} data-testid="update-status-card">
          {updateState.status === 'idle' && (
            <>
              <p className={styles.hint}>
                {canCheck
                  ? '「アップデートを確認」を押すと GitHub Releases の最新バージョンを確認します。'
                  : '開発ビルドのため、アプリ内アップデートは無効です。'}
              </p>
              <div className={styles.rowActions}>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  disabled={!canCheck}
                  onClick={() => void checkForUpdates({ silent: false })}
                  data-testid="update-check-btn"
                >
                  アップデートを確認
                </button>
                <button
                  type="button"
                  onClick={() => void openReleasePage()}
                  data-testid="update-open-releases-btn"
                >
                  GitHub Releases を開く
                </button>
              </div>
            </>
          )}

          {updateState.status === 'checking' && (
            <>
              <p className={styles.hint} data-testid="update-checking-text">
                最新バージョンを確認しています...
              </p>
              <div className={styles.rowActions}>
                <button type="button" disabled>
                  確認中...
                </button>
              </div>
            </>
          )}

          {updateState.status === 'up-to-date' && (
            <>
              <div className={styles.packTitleRow}>
                <span className={styles.packName} data-testid="update-uptodate-text">
                  最新のバージョンです
                </span>
                {updateState.checkedAtMs && (
                  <span className={styles.packDesc}>
                    （確認時刻: {formatCheckedAt(updateState.checkedAtMs)}）
                  </span>
                )}
              </div>
              <div className={styles.rowActions}>
                <button
                  type="button"
                  onClick={() => void checkForUpdates({ silent: false })}
                  data-testid="update-check-btn"
                >
                  もう一度確認
                </button>
                <button
                  type="button"
                  onClick={() => void openReleasePage()}
                  data-testid="update-open-releases-btn"
                >
                  GitHub Releases を開く
                </button>
              </div>
            </>
          )}

          {updateState.status === 'available' && (
            <>
              <div className={styles.packTitleRow}>
                <span className={styles.packName} data-testid="update-available-version">
                  新しいバージョン v{updateState.latestVersion} が利用可能です
                </span>
              </div>
              {updateState.assetName && (
                <span className={styles.packDesc}>対象ファイル: {updateState.assetName}</span>
              )}
              {updateState.releaseNotes && (
                <pre className={styles.releaseNotes} data-testid="update-release-notes">
                  {updateState.releaseNotes}
                </pre>
              )}
              <div className={styles.rowActions}>
                {canDownload ? (
                  <button
                    type="button"
                    className={styles.primaryBtn}
                    onClick={() => void downloadUpdate()}
                    data-testid="update-download-btn"
                  >
                    アップデートをダウンロード
                  </button>
                ) : (
                  <button
                    type="button"
                    className={styles.primaryBtn}
                    onClick={() => void openReleasePage()}
                    data-testid="update-open-releases-btn"
                  >
                    GitHub リリースページを開く
                  </button>
                )}
                {canDownload && (
                  <button
                    type="button"
                    onClick={() => void openReleasePage()}
                    data-testid="update-open-releases-btn"
                  >
                    リリースノートを見る
                  </button>
                )}
              </div>
            </>
          )}

          {updateState.status === 'downloading' && (
            <>
              <div className={styles.progressHeader}>
                <span className={styles.packName}>
                  v{updateState.latestVersion ?? ''} をダウンロード中...
                </span>
                <span className={styles.progressStats} data-testid="update-progress-text">
                  {updateState.progress
                    ? updateState.progress.totalBytes > 0
                      ? `${updateState.progress.percent}% (${formatBytes(updateState.progress.transferredBytes)} / ${formatBytes(updateState.progress.totalBytes)})`
                      : `${formatBytes(updateState.progress.transferredBytes)}`
                    : '準備中...'}
                </span>
              </div>
              <div
                className={styles.progressTrack}
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={updateState.progress?.percent ?? 0}
              >
                <div
                  className={styles.progressFill}
                  style={{ width: `${updateState.progress?.percent ?? 0}%` }}
                />
              </div>
              {updateState.mode === 'assisted' && (
                <div className={styles.rowActions}>
                  <button
                    type="button"
                    onClick={() => void cancelUpdateDownload()}
                    data-testid="update-cancel-btn"
                  >
                    キャンセル
                  </button>
                </div>
              )}
            </>
          )}

          {updateState.status === 'downloaded' && (
            <>
              <div className={styles.packTitleRow}>
                <span className={styles.packName} data-testid="update-downloaded-text">
                  v{updateState.latestVersion ?? ''} の準備が完了しました
                </span>
              </div>
              {updateState.mode === 'assisted' && (
                <p className={styles.hint}>
                  {updateState.platform === 'win32'
                    ? 'ダウンロードしたポータブル版を任意の場所へ置き換えて起動してください。'
                    : '開いたインストーラー (.dmg) のウィンドウで Onkai.app を Applications にドラッグして置き換えた後、Onkai を再起動してください。'}
                </p>
              )}
              <div className={styles.rowActions}>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  onClick={() => void requestApplyUpdate()}
                  data-testid="update-apply-btn"
                >
                  {applyLabel}
                </button>
                <button
                  type="button"
                  onClick={() => void openReleasePage()}
                  data-testid="update-open-releases-btn"
                >
                  GitHub Releases を開く
                </button>
              </div>
            </>
          )}

          {updateState.status === 'error' && (
            <div className={styles.warningBox} data-testid="update-error-box">
              <p className={styles.warningText}>
                {updateState.errorMessage || 'アップデートの確認・取得に失敗しました。'}
              </p>
              <div className={styles.rowActions}>
                <button
                  type="button"
                  onClick={() =>
                    void (updateState.assetName && canDownload
                      ? downloadUpdate()
                      : checkForUpdates({ silent: false }))
                  }
                  data-testid="update-retry-btn"
                >
                  再試行
                </button>
                <button
                  type="button"
                  onClick={() => void openReleasePage()}
                  data-testid="update-open-releases-btn"
                >
                  GitHub リリースページを開く
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      <div>
        <div className={styles.sectionLabel}>自動確認</div>
        <div className={styles.packRow}>
          <div className={styles.packInfo}>
            <span className={styles.packName}>起動時にアップデートを自動確認</span>
            <span className={styles.packDesc}>
              新しいリリースが公開されている場合にホーム画面へ通知します（自動ダウンロードは行いません）。
            </span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autoCheckUpdates}
            aria-label="起動時にアップデートを自動確認"
            className={`${styles.switch} ${autoCheckUpdates ? styles.switchOn : ''}`}
            onClick={handleToggleAutoCheck}
            data-testid="update-auto-check-switch"
          >
            <span className={styles.switchThumb} />
          </button>
        </div>
      </div>
    </div>
  )
}
