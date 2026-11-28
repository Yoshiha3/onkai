import { DEFAULT_THEME_PACK_ID } from '@core/types'
import { useProjectStore } from '../../store/useProjectStore'
import type { SettingsTabProps } from '../SettingsModal'
import { PackListPanel } from './PackListPanel'

export function ThemeSettingsTab({ onRequestRestoreSamples }: SettingsTabProps) {
  const availableThemePacks = useProjectStore((s) => s.availableThemePacks)
  const activeThemePackIds = useProjectStore((s) => s.settings.activeThemePackIds)
  const updateSettings = useProjectStore((s) => s.updateSettings)
  const reloadThemePacks = useProjectStore((s) => s.reloadThemePacks)
  const restoreSamplePacks = useProjectStore((s) => s.restoreSamplePacks)
  const openFolder = useProjectStore((s) => s.openFolder)

  return (
    <PackListPanel
      packs={availableThemePacks}
      activePackIds={activeThemePackIds}
      pinnedBaseId={DEFAULT_THEME_PACK_ID}
      hint="標準ベーステーマ（Minimal Light）は常に有効です。ダークテーマや追加テーマを上に重ねて配色・フォント・Stage Mode の見た目を変更できます（音源には影響しません）。"
      folderButtonLabel="テーマフォルダを開く"
      testIdPrefix="theme"
      onChangeActiveIds={(ids) => void updateSettings({ activeThemePackIds: ids })}
      onOpenFolder={() => void openFolder('themes')}
      onReload={() => void reloadThemePacks()}
      onRestoreSamples={() =>
        onRequestRestoreSamples
          ? onRequestRestoreSamples('themes')
          : void restoreSamplePacks('themes')
      }
    />
  )
}
