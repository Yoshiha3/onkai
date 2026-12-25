# アーキテクチャ & 拡張ガイド

Onkai は **「外側の UI・Electron ほど薄く、内側の純粋ドメインほど依存ゼロ」** となる疎結合モジュール構造を採用しています。保存形式・音源・書き出し形式・Stage Mode の演出・OS I/O はすべてインターフェースで分離されており、既存コードをほとんど触らずに差し替え・拡張できます。

---

## レイヤー構成と依存方向

```mermaid
flowchart TD
    UI["UI Layer (src/renderer/components/)<br/>Home / Transport / TrackList / PianoRoll / Stage / Settings"]
    App["Application Layer (src/renderer/)<br/>actions.ts / audioContext.ts / versionPreviewAudio.ts / useProjectStore / themeTokens"]
    Mod["Pluggable Modules<br/>codecs / persistence / audio / visualizers / packs / platform"]
    Core["Domain Core (src/core/) — 外部依存ゼロ<br/>types / trackTypes / drumKits / musicMath / history / versions / demoProject"]
    OS["Electron Main & Preload<br/>ファイルI/O / プロジェクト管理 / パック読込 / 設定永続化"]

    UI --> App
    UI --> Mod
    UI --> Core
    App --> Mod
    App --> Core
    Mod --> Core
    Mod <--> OS
    OS --> Core
```

### ディレクトリと責務

| ディレクトリ                 | 責務                                                                                                                                           | 主なファイル                                                                                                                                                                                                                                                              |
| :--------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/core/`                  | 音楽ドメイン型・トラック種別仕様・ドラムキット解決・時間計算・編集ロジック・Undo/Redo・バージョン管理（React / Electron / Web Audio 非依存）   | `types.ts`, `trackTypes.ts`, `drumKits.ts`, `musicMath.ts`, `history.ts`, `versions.ts`, `demoProject.ts`                                                                                                                                                                 |
| `src/codecs/`                | プロジェクトの保存・読込フォーマット抽象（`onkai/v2` デフォルト＋`onkai/v1` 後方互換・差し替え可能）                                           | `types.ts`, `CodecRegistry.ts`, `SimpleJsonV2Codec.ts`, `SimpleJsonV1Codec.ts`, `validation.ts`                                                                                                                                                                           |
| `src/persistence/`           | 保存方式（自動保存 / 手動保存）の差し替え可能な戦略モジュール                                                                                  | `types.ts`, `SaveStrategyRegistry.ts`, `DebouncedAutoSaveStrategy.ts`, `ManualSaveStrategy.ts`                                                                                                                                                                            |
| `src/packs/`                 | JSONC パース・テーマ優先順位＆テクスチャマージ・曲ごとの音源パック解決＆不足検出・CSS/テクスチャ動的適用                                       | `jsonc.ts`, `packMerger.ts`, `packOrder.ts`, `themeApplier.ts`, `themeProtocol.ts`, `themeTextures.ts`                                                                                                                                                                    |
| `src/audio/`                 | `BaseAudioContext` 共通設計の音源（標準・8bit DSP 波形）・レジストリ・単調増加スケジューラ・音声書き出し                                       | `scheduler.ts`, `AudioEngine.ts`, `VoiceRegistry.ts`, `AudioExporterRegistry.ts`, `voices/`, `exporters/`                                                                                                                                                                 |
| `src/visualizers/`           | Stage Mode 描画プラグイン（隔離サンドボックスホスト・標準ビジュアライザ・プロトコル型）                                                        | `types.ts`, `sandboxProtocol.ts`, `sandbox/host.ts`, `builtins/`, `MinimalFlowRenderer.ts`, `StudioMonitorRenderer.ts`, `PixelStageRenderer.ts`                                                                                                                           |
| `src/platform/`              | OS/ファイルI/O 抽象インターフェース・共有型安全 IPC 契約・アップデータ純粋ロジック（Electron / インメモリ実装）                                | `types.ts`, `ipcContract.ts`, `updater.ts`, `ElectronPlatformAdapter.ts`, `MemoryPlatformAdapter.ts`                                                                                                                                                                      |
| `src/main/` & `src/preload/` | Electron Main プロセス・自動生成 IPC ブリッジ・機能別 IPC ハンドラ・パックアセット配信プロトコル・セキュリティ・アップデータ・永続化リポジトリ | `main/index.ts`, `main/ipc/`, `security.ts`, `pathSecurity.ts`, `packAssetProtocol.ts`, `themeProtocol.ts`, `visualizerProtocol.ts`, `updaterService.ts`, `updateDownloader.ts`, `projectRepository.ts`, `settingsRepository.ts`, `packRepository.ts`, `preload/index.ts` |
| `src/renderer/`              | 薄い React UI・アプリ操作窓口・ショートカット定義・バージョン試聴制御・スライス分割された状態ストア                                            | `App.tsx`, `actions.ts`, `shortcuts.ts`, `audioContext.ts`, `versionPreviewAudio.ts`, `themeTokens.ts`, `store/useProjectStore.ts`, `store/slices/`, `components/`                                                                                                        |

---

## コア設計のポイント

### 1. 時間解像度（`PPQN = 480`）と三連符

- 1拍（4分音符）= `480 ticks`、4/4 拍子の 1小節 = `1920 ticks`。
- `1920` は `4, 8, 16, 32` だけでなく三連符の `6, 12, 24` でも割り切れるため、通常音符と三連符が混在しても浮動小数点誤差が発生しません。

### 2. 単調増加 Tick（Monotonic Absolute Tick）スケジューラ

- `src/audio/scheduler.ts` の `collectScheduledNotes()` と `AudioEngine` は、再生中の内部時間を折り返さず単調増加させます。
- UI 表示用の再生ヘッド位置（`getCurrentTick()`）のみ `% totalTicks` で折り返すことで、ループ境界を跨ぐ先読み窓での重複発音や欠落を構造的に防いでいます。

### 3. ピアノロールのモジュール分離・ビューポート仮想化・テクスチャ描画

- `pianoRollGeometry.ts`：座標変換・可視範囲カリング・ノーツ当たり判定（純粋 TS・単体テスト対象）
- `pianoRollInteraction.ts` / `usePianoRollInteraction.ts`：ポインタ状態機械（作成・伸縮・移動・範囲選択）とツール定義（純粋 TS・単体テスト対象）
- `pianoRollTextures.ts`：テーマパック PNG テクスチャの 9-slice 事前ベイク・トラック色ティント・`ImageBitmap` GPU キャッシュ・極小タイル展開
- `pianoRollRenderer.ts`：画面内に見えている範囲のみを描画する仮想化 Canvas レンダラー（グリッド線バッチ化・テクスチャ未指定時はフラット描画へ自動フォールバック）
- `PianoRoll.tsx`：スクロールスペーサー＋画面サイズ固定の Sticky Canvas とフッター UI。停止中はスクロール・編集・ズーム・シーク時のみのオンデマンド再描画とし、再生中のみ連続 `requestAnimationFrame` を回すことで省負荷を維持しています。
- この構成により、4小節でも 999小節でも Canvas のピクセル数と描画コストは一定です。

### 4. パックアセット配信プロトコル（`onkai-theme://` / `onkai-vis://`）

- テーマパックの画像・フォント（`onkai-theme://`）とビジュアライザパックのスクリプト・アセット（`onkai-vis://`）は、共通ヘルパー `src/main/packAssetProtocol.ts`（`servePackAsset` / `createPackDirectoryMap`）を経由して配信されます。
- 読み込み済みパックディレクトリへの厳密な閉じ込め（`resolveSafePackAssetPath` によるパストラバーサル・シンボリックリンク防止）と拡張子ホワイトリスト検証を 1 箇所に集約しています。

### 5. プロジェクトバージョン管理（`onkai/v2`）と個別試聴

- 純粋ロジックを `src/core/versions.ts` に集約し、全プロジェクトは最低 1 つのバージョン（初期値 `バージョン 1`）と `activeVersionId` を保持します。
- デフォルト保存形式は `SimpleJsonV2Codec`（`onkai/v2`）で全バージョンを `versions[]` 配列に格納します。`SimpleJsonV1Codec`（`onkai/v1` / `tone-bone/v1`）も `CodecRegistry` に登録したまま維持しているため、既存ファイルは読み込み時に自動で `バージョン 1` へ正規化されます。
- 編集時の Undo / Redo は現在アクティブなバージョンの曲データのみを巻き戻し、他バージョンの名前変更・削除状態は維持します（現在開いているバージョン自体は削除不可）。
- バージョン一覧モーダルでの個別試聴は `src/renderer/versionPreviewAudio.ts`（`VersionPreviewController`）が本編の `AudioEngine` とは独立したインスタンスで排他制御・シーク再生を行います。

---

## 各モジュールの拡張・差し替え方法

### 保存形式を追加・差し替える（`ProjectCodec`）

1. `src/codecs/` に `ProjectCodec`（`id`, `label`, `extensions`, `canDecode`, `encode`, `decode`）を実装したクラスを追加します。
2. `src/codecs/CodecRegistry.ts` の `createDefaultCodecRegistry()` で `registry.register(new MyCodec(), true)` のように登録します（第2引数 `true` でデフォルト保存形式を差し替え可能。旧形式も登録したままなら `decodeAuto()` で自動判別して開けます）。
3. 保存時の初期拡張子・ファイル選択ダイアログのフィルタ・ワークスペース一覧／作成／リネームはすべて `CodecRegistry`（`getDefaultExtension` / `getAllExtensions` / `getFileFilters`）から自動導出されるため、UI・ストア・Main の変更は不要です。

### 保存方式を追加・差し替える（`SaveStrategy`）

1. `src/persistence/` に `SaveStrategy`（`id`, `label`, `description`, `flushesSilentlyOnClose`, `onProjectChanged`, `prepareLeave`, `dispose`）を実装したクラスを追加します（新しい `id` を増やす場合は `src/core/types.ts` の `SaveMode` と `src/main/settingsRepository.ts` の設定バリデーションも更新します）。
2. `src/persistence/SaveStrategyRegistry.ts` の `createDefaultSaveStrategyRegistry()` に登録します（設定画面の「エディタ → プロジェクトの保存方式」から切替可能）。

### ビジュアライザー演出を追加する（ビジュアライザパック & 隔離サンドボックス）

- ビジュアライザはテーマ・音源と同じリソースパック方式で扱われ、標準パック・ユーザーパック（`~/Documents/Onkai/visualizers/`）ともに専用カスタムプロトコル `onkai-vis://` ＋ `<iframe sandbox="allow-scripts">` 内の隔離環境で実行されます（`window.onkai`・親 DOM・外部通信には一切アクセス不可）。
- **ユーザー追加**: `~/Documents/Onkai/visualizers/<id>/` に `pack.jsonc` と `index.js` を配置し、設定画面の「ビジュアライザ → 再読み込み」を押すだけで利用できます（詳細は [docs/resource-packs.md](resource-packs.md)）。
- **標準パック追加**:
  1. `resources/visualizers/<id>/pack.jsonc` にメタデータ（`id`, `name`, `entry`, `context`, `requiredThemePackIds`）を作成します。
  2. `src/visualizers/builtins/<id>.ts` に `export default { render(target, frame, preset, api) { ... } }` を追加すると、`electron.vite.config.ts` がビルド時に `out/visualizers/packs/<id>/index.js` へ自動バンドルします。

### 音源ボイスを追加・差し替える（`AudioVoice`）

1. `src/audio/voices/` に `AudioVoice`（`type`, `trigger(params)`）を実装したクラスを追加します。
2. `src/audio/VoiceRegistry.ts` の `createDefaultVoiceRegistry()` に登録すると、リアルタイム再生（`AudioEngine`）とオフライン書き出し（`WavExporter` 等）の両方で自動的に利用されます。

### 音声書き出し形式を追加する（`AudioExporter`）

1. `src/audio/exporters/` に `AudioExporter`（`id`, `label`, `extension`, `export(project, instruments) => Promise<Uint8Array>`）を実装します。
2. `src/audio/AudioExporterRegistry.ts` の `createDefaultAudioExporterRegistry()` に登録します。
3. 書き出し処理は `src/renderer/actions.ts` の `exportCurrentProject(exporterId)` と汎用 IPC（`audio:saveExport` / `PlatformAdapter.saveExportFile`）を経由するため、Main プロセスや Preload を修正せずに新形式を書き出せます。`SynthVoice` / `DrumVoice` は `BaseAudioContext` 対応のため、`OfflineAudioContext` でリアルタイム再生と完全に同じ音色・バランスをオフラインレンダリングできます。

### 設定タブを追加する

1. `src/renderer/components/settings/` に新しいタブコンポーネントを作成します。
2. `src/renderer/store/types.ts` の `SettingsTabId` に ID を追加し、`src/renderer/components/SettingsModal.tsx` の `SETTINGS_TABS` 配列に 1 エントリ追加するだけでタブ切替と描画が自動で反映されます。

### キーボードショートカットを追加・変更する

- `src/renderer/shortcuts.ts` の `SHORTCUT_BINDINGS` 宣言テーブルにエントリを追加・変更します（`App.tsx` のイベントリスナ変更は不要）。

### アプリ内アップデート（ハイブリッド型）の仕組みと拡張

- 純粋ロジック（SemVer 比較・環境別更新モード判定・アセット選定・URL/ファイル名検証・`SHA256SUMS.txt` パース）を `src/platform/updater.ts` に集約し、Main プロセスの `src/main/updaterService.ts` が実行方式を切り替えます。
  - **Windows (NSIS) / Linux (AppImage)**: `electron-updater` によりダウンロードから再起動適用まで完全自動（適用前に既存の未保存変更ガード `prepareLeaveCurrentProject()` を経由）。
  - **macOS（未署名ビルド）/ Windows (Portable)**: GitHub Releases API から該当アセットを Main プロセスで直接ダウンロード・SHA-256 検証し、`.dmg` の自動マウントまたは保存先フォルダ表示を行います。
  - Renderer の CSP（`connect-src 'none'`）を維持するため、外部通信はすべて Main プロセスに閉じ、`IPC_CHANNELS` / `IPC_EVENTS` 経由で状態同期します。
- **将来 macOS に Apple Developer 署名・公証を導入する場合**:
  1. `electron-builder.yml` の `mac.target` に `zip` を追加します（`Squirrel.Mac` 用）。
  2. `src/main/index.ts` の `UpdateService` 生成オプションで `env.isMacAutoUpdateEnabled: true` に切り替えるだけで、UI・IPC を変更せずに macOS も完全自動アップデートへ移行できます。
