# Onkai

**学習コストが低く、見て楽しめる、拡張可能なシンプル DAW ソフト**（Electron + React + TypeScript）

Onkai は、直感的なピアノロール打ち込みと静かで美しい再生演出（Stage Mode）、そして **リソースパック方式により、テーマ・音源・ビジュアライザを後からフォルダ追加だけで差し替え・拡張できる設計** を備えたデスクトップ DAW です。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/edit-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/images/edit-light.png">
  <img alt="Onkai 編集画面" src="docs/images/edit-light.png">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/stage-studio-monitor-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/images/stage-studio-monitor-light.png">
  <img alt="Onkai Stage Mode（Studio Monitor）" src="docs/images/stage-studio-monitor-light.png">
</picture>

---

## 主な特徴

- **直感的なピアノロール＆三連符対応グリッド**
  - 内部解像度 `PPQN = 480` により、通常音符（`1/4`, `1/8`, `1/16`, `1/32`）と三連符（`1/6`, `1/12`, `1/24`）をワンクリックでシームレスに切り替え・混在可能。
  - 最大 **999 小節** まで対応（ビューポート仮想化 Canvas により、長尺曲でも軽快に動作）。
  - クリック入力に加えて、トラックパッド向けの **キー入力モード**（指定した英字キーを押して配置・カーソル移動で長さ調節、日本語入力オンでも反応）を「設定 → エディタ」から選択可能。
  - 新規ノーツは直前に扱ったノーツの長さを自動引き継ぎ（Synth トラック対象・「設定 → エディタ」でグリッド幅合わせに切替可能）。
  - 範囲選択・まとめ移動・移調（半音 / オクターブ）・長さ伸縮・コピー＆ペースト・トラックパッドピンチズーム・ドラッグ端オートスクロール・Undo / Redo 対応。
- **複数トラック＆電子音・8bit・リズム音源**
  - Web Audio API（`BaseAudioContext` 共通設計）による電子音シンセ＆データ駆動の合成ドラムキット（カスタムレーン定義・標準レーン継承に対応）。
  - 任意 Duty 比の帯域制限パルス波・4bit 階段状波形（振幅量子化）・15bit LFSR ノイズ（通常／金属音モード）に対応し、標準で `Default Electronic Kit` と **`8-Bit Chip Kit`** を同梱。
  - トラックごとの音色選択、Mute (`M`) / Solo (`S`)、音量バランス、ドラッグ＆ドロップによるトラック並べ替え、ダブルクリックでのインライン名前変更。
- **Stage Mode（見て楽しめる鑑賞・再生モード）**
  - ワンクリックでウィンドウ全体を使った再生モードに切替（再生 / 一時停止 / 停止 / 設定切替に対応）。
  - 隔離サンドボックス（`onkai-vis://` ＋ `<iframe sandbox="allow-scripts">`）内で実行される **ビジュアライザパック方式** を採用し、標準で 3 種類のビジュアライザを同梱：
    - **Minimal Flow**：横スクロールの流れるノーツ、発音に連動した波紋、リアルタイム波形によるミニマルな演出。
    - **Studio Monitor**：落下ノーツ＆ライブ鍵盤・タイムライン・リズム・五度圏クロマポリゴン・スペクトラム・オシロスコープ・トラックメーターを備えたスタジオモニター風ダッシュボード（専用テーマ `Studio Monitor Theme` を切替時に自動適用）。
    - **8-Bit Pixel Stage**：2px ドットグリッドで描くレトロコンソール風のノートフロー＆ピクセルスパーク・量子化オシロスコープ・20 バンド LED スペクトラム・トラック別 LED メーター（専用テーマ `8-Bit Pixel` を切替時に自動適用）。
  - ユーザー自作ビジュアライザ（2D Canvas / WebGL 等）も `visualizers/` フォルダへの配置だけで追加可能。
- **曲内バージョン管理（複製・試聴・切り替え）**
  - 1 つのプロジェクト（`.json` / `onkai/v2` 形式）の中に複数バージョンを保持可能（既存の `onkai/v1` 形式も自動で読み込み・移行に対応）。
  - 「元のアレンジを残したまま別案を試したい」ときにピアノロール下部からワンクリックで現在のバージョンを複製・切り替えできます（デフォルト名は連番 `バージョン N` を自動入力）。
  - バージョン一覧モーダルでは、更新日時・基本情報（BPM / 小節数 / トラック数 / ノート数）の確認に加え、**シークバー付きの個別試聴**・切り替え・インライン名前変更・不要バージョンの削除（開いているバージョンは保護）が行えます。
- **ホーム画面（プロジェクト管理）＆自動保存**
  - ワークスペース内（`projects/`）の曲を一覧表示し、ダブルクリック（または `Enter`）で編集画面へ移動、編集画面の「← ホーム」からいつでも戻れます。
  - ホーム画面から新規作成・デモ曲追加・名前変更（JSON 内の曲名とファイル名を同時更新）・複製・削除（OS のゴミ箱へ移動）に対応。
  - デフォルトで**自動保存 ON**（編集後の自動保存＋ホーム帰還時の即時保存）。「設定 → エディタ」から手動保存（離脱時に未保存確認）へ切り替え可能です。
  - 1曲1ファイルのシンプルな `.json` 形式で保存し、`OfflineAudioContext` による **16-bit PCM `.wav` 書き出し** に対応。
  - デフォルトで `~/Documents/Onkai/`（`projects/`, `exports/`, `themes/`, `sounds/`, `visualizers/`）を使用。設定画面から任意の場所に変更可能。
- **リソースパック（テーマ・音源・ビジュアライザの分離拡張）**
  - **テーマパック**（`themes/`：`Minimal Light` / `Minimal Dark` / `8-Bit Pixel` / `Studio Monitor Theme` 標準同梱）：標準ベーステーマ（`Minimal Light`）を最下層に固定し、ダークテーマや追加テーマをトグル ON/OFF・ドラッグ＆ドロップで重ねて優先順位を変更可能（ビルド不要・即時反映）。CSS トークン・`override.css` に加え、`textures/` に PNG/WebP を置くだけの 9-slice / タイル差し替えや同梱フォント（`onkai-theme://`）にも対応。
  - **音源パック**（`sounds/`：`Default Electronic Kit` / `8-Bit Chip Kit` 標準同梱）：**曲ごとに有効化・保存**する方式。テーマを切り替えても曲の音色に影響せず、未導入パックを参照する曲を開いた場合は無音フォールバック＋警告バナーを表示し、パック配置後に元の音色を復元できます。
  - **JSONC＆サンプル自動生成**：コメント・末尾カンマ対応の `.jsonc` 形式で記述可能。初回起動時に解説コメント付きサンプルパック（テーマ / 音源 / ビジュアライザ）を自動配置し、設定画面からいつでも再生成できます。
- **アプリ内アップデート（ハイブリッド型）**
  - 起動時の自動確認・ホーム画面通知バナー・設定画面「アップデート」タブに対応。
  - **Windows (インストーラー) / Linux (AppImage)**：アプリ内でダウンロードから再起動適用まで自動実行（未保存変更ガード付き）。
  - **macOS / Windows (ポータブル版)**：GitHub Releases から該当ファイルをダウンロードし `SHA256SUMS.txt` で SHA-256 検証を行ったうえで、インストーラー（`.dmg`）起動または保存先フォルダ表示まで支援。

---

## スクリーンショット

標準同梱のテーマパック（`Minimal Light` / `Minimal Dark` / `8-Bit Pixel`）やビジュアライザパックを切り替えることで、同じ曲でも異なる見た目と演出を楽しめます。

### 編集画面（ピアノロール）

|                     Minimal Light                      |                     Minimal Dark                     |
| :----------------------------------------------------: | :--------------------------------------------------: |
| ![Onkai 編集画面（Light）](docs/images/edit-light.png) | ![Onkai 編集画面（Dark）](docs/images/edit-dark.png) |

### 8-Bit Pixel テーマ＆8-Bit Pixel Stage（標準同梱）

PNG テクスチャ（9-slice・タイル）とドットフォントで UI 全体の質感を切り替えられる `8-Bit Pixel` テーマ、および連動する 2px ドットグリッド演出 `8-Bit Pixel Stage` です。

|                      編集画面（8-Bit Pixel）                      |            Stage Mode（8-Bit Pixel Stage）             |
| :---------------------------------------------------------------: | :----------------------------------------------------: |
| ![Onkai 編集画面（8-Bit Pixel）](docs/images/edit-pixel-8bit.png) | ![8-Bit Pixel Stage](docs/images/stage-pixel-8bit.png) |

### Stage Mode — Minimal Flow（標準同梱）

横スクロールの流れるノーツと発音に連動する波紋・リアルタイム波形によるミニマルな演出です。

|                               Light                                |                               Dark                               |
| :----------------------------------------------------------------: | :--------------------------------------------------------------: |
| ![Minimal Flow（Light）](docs/images/stage-minimal-flow-light.png) | ![Minimal Flow（Dark）](docs/images/stage-minimal-flow-dark.png) |

### Stage Mode — Studio Monitor（標準同梱）

落下ノーツ＆ライブ鍵盤・タイムライン・リズム・五度圏・32 バンドスペクトラム・オシロスコープ・トラックメーターを備えたスタジオモニター風ダッシュボードです。

|                                 Light                                  |                                 Dark                                 |
| :--------------------------------------------------------------------: | :------------------------------------------------------------------: |
| ![Studio Monitor（Light）](docs/images/stage-studio-monitor-light.png) | ![Studio Monitor（Dark）](docs/images/stage-studio-monitor-dark.png) |

### Stage Mode — Sample Falling Piano Roll（初回自動生成サンプル）

初回起動時に `visualizers/` へ自動生成される自作向けサンプルパックです。ソースコードを編集して独自のビジュアライザを作成できます。

|                                         Light                                         |                                        Dark                                         |
| :-----------------------------------------------------------------------------------: | :---------------------------------------------------------------------------------: |
| ![Sample Falling Piano Roll（Light）](docs/images/stage-falling-piano-roll-light.png) | ![Sample Falling Piano Roll（Dark）](docs/images/stage-falling-piano-roll-dark.png) |

---

## キーボードショートカット

| 操作                                          | macOS                                              | Windows / Linux                                     |
| :-------------------------------------------- | :------------------------------------------------- | :-------------------------------------------------- |
| 再生 / 一時停止                               | `Space`                                            | `Space`                                             |
| 元に戻す (Undo)                               | `Cmd + Z`                                          | `Ctrl + Z`                                          |
| やり直し (Redo)                               | `Cmd + Shift + Z`                                  | `Ctrl + Shift + Z`                                  |
| 現在のトラックの全ノーツを選択                | `Cmd + A`                                          | `Ctrl + A`                                          |
| 選択ノーツをコピー                            | `Cmd + C`                                          | `Ctrl + C`                                          |
| ペースト（再生位置へ）                        | `Cmd + V`                                          | `Ctrl + V`                                          |
| 選択ノーツを半音移調（Drum は上下レーン移動） | `↑` / `↓`                                          | `↑` / `↓`                                           |
| 選択ノーツを 1 オクターブ移調（Synth のみ）   | `Shift + ↑` / `Shift + ↓`                          | `Shift + ↑` / `Shift + ↓`                           |
| 選択ノーツを削除                              | `Delete` / `Backspace`                             | `Delete` / `Backspace`                              |
| ノーツの選択を解除                            | `Esc`                                              | `Esc`                                               |
| 上書き保存                                    | `Cmd + S`                                          | `Ctrl + S`                                          |
| 名前を付けて保存                              | `Cmd + Shift + S`（または `Shift + 保存クリック`） | `Ctrl + Shift + S`（または `Shift + 保存クリック`） |
| 新規プロジェクト作成                          | `Cmd + N`                                          | `Ctrl + N`                                          |
| 選択プロジェクトを開く（ホーム画面）          | `Enter`                                            | `Enter`                                             |
| Stage Mode 終了 / モーダルを閉じる            | `Esc`                                              | `Esc`                                               |

### ピアノロール操作

- **下部 `?` ボタン**：操作ヒント・ショートカット一覧モーダルを表示

- **左クリック**（クリック入力モード）：ノーツ配置（Synth トラックでは右方向の別グリッドへ `8px` 以上ドラッグで長さ調節）
- **配置キー押下**（キー入力モード・デフォルト `A`）：カーソル位置にノーツ配置、押したままカーソル移動で長さ調節
- **ノーツ本体ドラッグ**：移動（複数選択時はまとめて移動）
- **ノーツ右端ドラッグ**：長さ伸縮（Synth トラックのみ）
- **右クリック**：ノーツ削除
- **ノーツを `Shift + 左クリック`**：選択状態の追加 / 解除をトグル
- **空白を `Shift + ドラッグ`**（または下部バー「範囲選択」モード）：矩形範囲選択
- **トラックパッドのピンチイン / アウト**（または下部 `-` / `+` ボタン）：横方向の拡大・縮小
- **上部の小節ルーラーをクリック**：再生ヘッドを移動
- **左端の鍵盤 / ドラム名をクリック**：音を試聴

---

## ダウンロード & インストール

[GitHub Releases](https://github.com/Yoshiha3/onkai/releases) からお使いの OS 向けバイナリをダウンロードできます。

| OS                                    | ファイル                                                                     |
| :------------------------------------ | :--------------------------------------------------------------------------- |
| macOS (Apple Silicon)                 | `Onkai-<version>-mac-arm64.dmg`                                              |
| macOS (Intel)                         | `Onkai-<version>-mac-x64.dmg`                                                |
| Windows (インストーラー / ポータブル) | `Onkai-<version>-win-x64-setup.exe` / `Onkai-<version>-win-x64-portable.exe` |
| Linux (AppImage)                      | `Onkai-<version>-linux-x64.AppImage`                                         |

### 初回起動時の注意（未署名バイナリ）

- **macOS**: Gatekeeper により「開発元が未確認」または「壊れているため開けません」と表示される場合は、`/Applications` にドラッグ＆ドロップした後、ターミナルで以下を実行してから起動してください。

  ```bash
  xattr -cr "/Applications/Onkai.app"
  ```
- **Windows**: SmartScreen の警告画面が表示された場合は「詳細情報」→「実行」を選択してください。
- **Linux**: 実行権限を付与して起動してください。

  ```bash
  chmod +x Onkai-*.AppImage
  ./Onkai-*.AppImage
  ```

---

## 開発・テスト・アプリ化

### 必要環境

- Node.js 20 以上（macOS / Windows / Linux 対応）

### セットアップと起動

```bash
npm install
npm run dev
```

### テストと品質チェック

```bash
# TypeScript 厳格型チェック
npm run typecheck

# Lint / フォーマットチェック (Biome)
npm run check

# 単体テスト + 結合テスト (Vitest)
npm run test

# 単体テストのみ / 結合テストのみ
npm run test:unit
npm run test:integration

# 実 Electron アプリ起動 E2E テスト (Playwright)
npm run test:e2e
```

### ネイティブアプリのパッケージング

```bash
# 現在の OS 向けに dist/ へ出力
npm run package

# OS 指定ビルド
npm run package:mac
npm run package:win
npm run package:linux

# build/icon.svg から各 OS 用アイコン (.png / .icns / .ico) を再生成
npm run icons:generate
```

### GitHub Actions による自動ビルド & リリース配布

- **CI（`.github/workflows/ci.yml`）**: `main` への push および PR 時に `typecheck` / `check` / `test` / `build` / Electron E2E テストを自動実行します。
- **テスト用バイナリのダウンロード（手動実行）**: GitHub の **Actions → Build & Release → Run workflow** から任意ブランチの macOS / Windows / Linux バイナリをビルドし、Artifacts からダウンロードできます。
- **GitHub Releases への配布（タグ push）**:
  1. `package.json` の `version` を更新してコミット
  2. バージョンに一致するタグを push（例: `git tag v0.3.0 && git push origin v0.3.0`）
  3. 3 OS のバイナリ・自動更新用メタデータ・`SHA256SUMS.txt` が添付された **Draft Release** が自動作成されるため、内容を確認して Publish します。

> **トラブルシューティング（Electron バイナリ未展開エラーが出る場合）**
> Node.js v24.16+ / v26+ 環境における `extract-zip` / `yauzl` の互換性不具合は `package.json` の `overrides` で対策済みです。過去に不完全な状態でインストールされた `node_modules/electron` が残っている場合や、`postinstall` スクリプトがスキップされた場合は、`node_modules/electron/dist` を削除したうえで `npm install`（または `node node_modules/electron/install.js`）を実行すると解消します。

---

## ワークスペースフォルダ構成

デフォルトの保存先（設定画面「保存先フォルダ」から変更可能）：

```text
~/Documents/Onkai/
├── projects/     # 曲ファイル (<曲名>.json)
├── exports/      # 書き出した音声ファイル (<曲名>.wav)
├── themes/       # ユーザー自作・追加のテーマパック（見た目・Stage Mode プリセット）
├── sounds/       # ユーザー自作・追加の音源パック（シンセ音色・カスタムドラムキット定義）
└── visualizers/  # ユーザー自作・追加のビジュアライザパック（Stage Mode 演出）
```

---

## ドキュメント

- [docs/architecture.md](docs/architecture.md) — システム設計・責務分離・各モジュールの拡張方法（保存形式・音源・ビジュアライザ・アプリ内アップデート）
- [docs/resource-packs.md](docs/resource-packs.md) — リソースパック自作ガイド（テーマ / 音源 / ビジュアライザ・JSONC 記法・CSS トークン・PNG テクスチャ差し替え・カスタムドラム定義）

---

## サードパーティライセンス

- **DotGothic16**（`resources/themes/pixel-8bit/fonts/DotGothic16-Regular.ttf`）— Copyright 2020 The DotGothic16 Project Authors (Fontworks Inc.), [SIL Open Font License 1.1](resources/themes/pixel-8bit/fonts/OFL.txt)
