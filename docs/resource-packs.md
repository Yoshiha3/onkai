# テーマ・音源・ビジュアライザパック作成ガイド

Onkai は **見た目（テーマパック）**・**音色（音源パック）**・**Stage Mode 演出（ビジュアライザパック）** をそれぞれ独立したフォルダで管理し、**フォルダを追加するだけで差し替え・拡張** できるリソースパック方式を採用しています。

- 標準同梱パック（`Minimal Light` / `Minimal Dark` / `8-Bit Pixel` / `Studio Monitor Theme` / `Default Electronic Kit` / `8-Bit Chip Kit` / `Minimal Flow` / `Studio Monitor` / `8-Bit Pixel Stage`）はアプリ本体側に格納されており、ユーザー用フォルダ（`themes/`・`sounds/`・`visualizers/`）には初回起動時にコメント付きのサンプルパック（`themes/sample-theme/`・`sounds/sample-sound/`・`visualizers/sample-visualizer/`）が 1 つずつ自動配置されます（不要な場合は削除しても再起動で復活しません。設定画面の「サンプルを再生成」からいつでも復元できます）。
- パック内の設定ファイルは **`.jsonc`（コメント・末尾カンマ付き JSON）** を標準とし、シンプルな `.json` もそのまま読み込めます。サンプルを複製し、コメントを外しながら編集して試せます。
- **テーマはアプリ全体**に適用され、**音源パックは曲ごと**に切り替えます（曲ファイル `<曲名>.json` に必要な音源パックが記録されます）。
- 曲が必要とする音源パックが `sounds/` フォルダに見つからない場合は、元の音色設定を保持したまま該当トラックは無音となり、編集画面上部の警告バナーと音色メニューで案内されます。不足パックを配置して「再読み込み」すると元の音色が復元されます。

---

## 配置場所と適用方法

1. アプリ内の **「設定 → テーマ → テーマフォルダを開く」**（`~/Documents/Onkai/themes/`）、**「設定 → ビジュアライザ → ビジュアライザフォルダを開く」**（`~/Documents/Onkai/visualizers/`）、または **「設定 → 音源パック → 音源フォルダを開く」**（`~/Documents/Onkai/sounds/`）をクリックします。
2. その中に好きな名前のフォルダを作成し、必要なファイルを配置します。
3. アプリに戻り **「再読み込み」** をクリックして、使用するパックを有効化（テーマはトグル ON、ビジュアライザは選択、音源は曲ごとにトグル ON）します。

### 優先順位と適用ルール

- **テーマパック（アプリ全体）**: **「有効なパック（上が優先）」** リストで、**上にあるパックほど優先して下位のパックを部分上書き** します。ドラッグ＆ドロップで優先順を並べ替えられます（標準ベース `Minimal Light` は常に最下層に固定）。
- **音源パック（曲ごと）**: **上書きや並べ替えはなく**、現在開いている曲で有効化したパックの音色がトラックの音色メニューから選択できるようになります（標準ベース `Default Electronic Kit` は常に有効）。設定画面ではパックの種類（シンセ・ドラム）別に表示されます。
- 標準同梱パック（例：`minimal-light`, `default-sounds`）と同じ `id` を持つユーザーパックを配置すると、同梱パックの定義そのものを置き換えることもできます（ユーザー側を削除すれば元に戻ります）。

---

## テーマパックの構成（`themes/`）

必須なのは `pack.jsonc`（または `pack.json`）のみです。その他はカスタマイズしたいものだけ配置してください。

```text
themes/my-pastel-theme/
├── pack.jsonc        # 【必須】パックのメタデータ（.json も可）
├── tokens.jsonc      # 【任意】CSS デザイントークンの上書き（.json も可）
├── textures/         # 【任意】PNG/WebP テクスチャ（ファイル名で自動適用）
├── textures.jsonc    # 【任意】ドット絵補間OFFや 9-slice 幅の微調整（.json も可）
├── override.css      # 【任意】自由な追加・上書き CSS
└── visualizer.jsonc  # 【任意】Stage Mode の演出設定（.json も可）
```

> 後方互換のため、`theme/tokens.json`・`theme/override.css`・`visualizer/preset.json` の配置も読み込み可能です。

### 1. `pack.json`（必須）

```json
{
  "id": "my-pastel-theme",
  "name": "My Pastel",
  "version": "1.0.0",
  "author": "Your Name",
  "description": "Soft pastel colors for calm composing."
}
```

> 読み込み時に必須検証されるのは `id`（英数字・ハイフン・アンダースコア・ドットのみ、`.` / `..` 不可）と `name`（空でない文字列）ですが、`description` は設定画面の一覧に表示されるため、上記5項目すべてを記述することを推奨します。

### 2. `tokens.json`（任意・部分上書き可能）

| トークン名                                                               | 用途                                                          |
| :----------------------------------------------------------------------- | :------------------------------------------------------------ |
| `--bg-app`                                                               | アプリ全体の背景色                                            |
| `--bg-surface`                                                           | ヘッダー・サイドバー・モーダル等のパネル背景色                |
| `--bg-surface-alt`                                                       | 選択カードや入力ボックス等の補助背景色                        |
| `--bg-hover`                                                             | ボタンホバー時の背景色                                        |
| `--border-subtle` / `--border-strong`                                    | 枠線（弱 / 強）                                               |
| `--text-primary` / `--text-secondary` / `--text-muted`                   | 文字色（主 / 副 / 控えめ）                                    |
| `--accent-primary` / `--accent-primary-hover` / `--accent-contrast`      | アクセントカラーと上に載る文字色                              |
| `--danger` / `--solo-active` / `--mute-active`                           | 削除・Solo・Mute の状態色                                     |
| `--grid-bg` / `--grid-row-alt`                                           | ピアノロールの白鍵行 / 黒鍵行の背景色                         |
| `--grid-line-bar` / `--grid-line-beat` / `--grid-line-sub`               | 小節線 / 拍線 / 細分化グリッド線                              |
| `--playhead`                                                             | 再生ヘッドの色                                                |
| `--selection-fill` / `--selection-border`                                | 範囲選択ボックスの塗り・枠線                                  |
| `--track-color-0` 〜 `--track-color-5`                                   | トラック別カラーパレット（6色）                               |
| `--radius-sm` / `--radius-md`                                            | 角丸サイズ                                                    |
| `--font-ui` / `--font-mono`                                              | UI フォント / 等幅フォント                                    |
| `--pr-note-radius`                                                       | ピアノロールのノーツ角丸サイズ（px、既定 `4`）                |
| `--pr-bar-shade`                                                         | 小節ごとの交互シェード色（既定 `transparent`）                |
| `--pr-key-label-light` / `--pr-key-label-dark` / `--pr-key-label-active` | テクスチャ鍵盤の文字色（黒鍵用 / 白鍵用 / 発音中）            |
| `--viz-monitor-accent` / `--viz-monitor-chroma`                          | Studio Monitor の計器アクセント色 / 五度圏クロマ色            |
| `--viz-monitor-panel-radius`                                             | Studio Monitor のパネル角丸サイズ（px、`0`〜`24`、既定 `10`） |

例（アクセント色だけ差し替える最小テーマパック）：

```json
{
  "--accent-primary": "#2f8f7b",
  "--accent-primary-hover": "#257564",
  "--playhead": "#2f8f7b"
}
```

### 3. `textures/` と `textures.jsonc`（任意・PNG テクスチャ差し替え）

`textures/` フォルダに以下の決まったファイル名で `.png`（または `.webp`）を置くだけで、9-slice・タイル・スプライトとして DOM UI やピアノロールへ自動適用されます（上位のテーマパックで個別ファイルだけ部分上書きも可能）。

| ファイル名（`textures/` 配下）                                   | 適用箇所                                                   | 描画方式                           |
| :--------------------------------------------------------------- | :--------------------------------------------------------- | :--------------------------------- |
| `ui-panel.png`                                                   | ヘッダー・サイドバー・フッター・モーダル枠                 | 9-slice（既定 `3px`）              |
| `ui-card.png` / `ui-card-selected.png`                           | トラックカード・プロジェクトカード（通常 / 選択中）        | 9-slice（既定 `3px`）              |
| `ui-button.png` / `ui-button-hover.png` / `ui-button-active.png` | ボタン（通常 / ホバー / 押下・ON）                         | 9-slice（既定 `3px`）              |
| `ui-input.png`                                                   | テキスト・数値入力欄・セレクトボックス                     | 9-slice（既定 `3px`）              |
| `ui-bg-tile.png`                                                 | ホーム画面背景の繰り返しタイル                             | タイル繰り返し                     |
| `ui-slider-track.png` / `ui-slider-thumb.png`                    | 音量スライダーの溝 / つまみ                                | 9-slice（既定 `2px`） / スプライト |
| `pr-note.png` / `pr-note-selected.png` / `pr-note-hit.png`       | ピアノロールのノーツ（白ベース画像をトラック色で自動着色） | 9-slice（既定 `3px`・自動着色）    |
| `pr-key-white.png` / `pr-key-black.png` / `pr-key-drum.png`      | 鍵盤（白鍵 / 黒鍵 / ドラムレーン）                         | 9-slice（既定 `3px`）              |
| `pr-key-active.png`                                              | 発音中の鍵盤（白ベース画像をトラック色で自動着色）         | 9-slice（既定 `3px`・自動着色）    |
| `pr-grid-tile.png` / `pr-grid-alt-tile.png`                      | ピアノロール白鍵行 / 黒鍵行の背景タイル                    | タイル繰り返し                     |
| `pr-playhead-cap.png`                                            | ルーラーの再生ヘッド先端                                   | スプライト                         |

ドット絵向けに補間をオフにしたい場合や、特定スロットの 9-slice 幅（単一数値または `[top, right, bottom, left]` 配列、各 `0`〜`64`）・自動着色（`tint`）を微調整したい場合のみ、任意の `textures.jsonc` を配置します：

```jsonc
{
  "pixelated": true,
  "slots": {
    "ui-panel": { "slice": 4 },
    "pr-note": { "slice": 3, "tint": true }
  }
}
```

#### CSS とテクスチャの併用・同梱フォントの読み込み

- `textures/` を置かなければ従来の CSS トークン＋フラット描画になり、**置いたファイル名のスロットだけ** が自動で画像描画へ切り替わります。適用順は `tokens.jsonc` → `textures/` の自動生成 CSS → `override.css` のため、`override.css` でさらに細かい余白や文字影を調整できます。
- パック内に同梱したフォント（`.ttf` / `.woff2`）や画像は専用プロトコル `onkai-theme://assets/packs/<packId>/<相対パス>` で読み込めます（`override.css` で `@font-face` を定義し、`tokens.jsonc` の `--font-ui` / `--font-mono` で指定可能）：

```css
@font-face {
  font-family: "MyPixelFont";
  src: url("onkai-theme://assets/packs/my-pixel-theme/fonts/MyPixelFont.woff2") format("woff2");
  font-display: swap;
}
```

### 4. `visualizer.json`（任意・部分上書き可能）

Stage Mode のビジュアライザで使われる配色や不透明度などの見た目パラメータを設定します（使用するビジュアライザの種類自体は設定画面の「ビジュアライザ」タブから選択します）。

```json
{
  "background": "#f6f7f9",
  "waveColor": "#3b6ea5",
  "gridColor": "#e2e6ed",
  "noteOpacity": 0.9,
  "rippleScale": 1.0,
  "showWaveform": true
}
```

---

## 音源パックの構成（`sounds/`）

```text
sounds/my-sound-pack/
├── pack.jsonc         # 【必須】パックのメタデータ（.json も可）
└── instruments.jsonc  # 【任意】追加するシンセ・ドラム音色定義（.json も可）
```

> 後方互換のため、`sounds/instruments.json` の配置も読み込み可能です。

### `pack.jsonc` のドラム継承オプション

- `"inheritDefaultDrumLanes": true` を指定すると、ドラムキットで省略したレーンは標準ドラム（9 レーン）の対応レーンへ自動フォールバックし、未知の `id` は新規レーンとして末尾に追加されます。
- 省略時（または `false`）は、`instruments.jsonc` に記述したレーンだけがピアノロールに表示されます。

### `instruments.jsonc`

有効化したパックのシンセ・ドラム音色はすべてトラックの音色メニューから選択できます（別パックとの上書き・衝突はありません）。

#### シンセ音色（`type: "synth"`）

```jsonc
[
  {
    "id": "retro-lead",
    "name": "Retro Lead",
    "type": "synth",
    "synth": {
      "waveform": "square",
      "attack": 0.005,
      "decay": 0.12,
      "sustain": 0.4,
      "release": 0.12,
      "filterCutoff": 2400,
      "detuneCents": 3,
      "gainScale": 0.55
    }
  }
]
```

- `waveform`: `"sine"` | `"square"` | `"sawtooth"` | `"triangle"` | `"pulse"` | `"lfsr-noise"`
- `duty`: `waveform: "pulse"` のときの Duty 比（`0.05` 〜 `0.95`、例: `0.125`, `0.25`, `0.5`・省略時 `0.5`）
- `noiseMode`: `waveform: "lfsr-noise"` のときの 15bit LFSR モード（`"normal"` | `"metallic"`・省略時 `"normal"`）
- `quantizeSteps`: 振幅量子化ステップ数（例: `16` で 4bit 階段状波形・省略可）
- `attack`, `decay`, `release`: 秒数（例: `0.01`）
- `sustain`: `0.0` 〜 `1.0`
- `filterCutoff`: ローパスフィルタのカットオフ周波数（Hz・省略可）
- `detuneCents`: デチューン量（セント・省略可）
- `gainScale`: 音量補正係数（省略時 `0.8`）

#### ドラムキット（`type: "drum"`）

`drum.lanes` にレーン定義の配列を記述します。各レーンは任意の `gainScale`（既定 `1.0`）を持ち、`tone`（オシレータ）・`noise`（ホワイトノイズまたはクロック駆動の 15bit LFSR ノイズ）・`metallic`（金属倍音）を自由に組み合わせて作成できます。新しい `id` を書けばピアノロールに新規レーンを追加できます。

- `tone`: `waveform`（`"sine"` | `"square"` | `"sawtooth"` | `"triangle"` | `"pulse"`）, `duty`, `quantizeSteps`, `startFreq`, `endFreq`, `pitchDecay`, `decay`, `gain`（既定 `1.0`）
- `noise`: `source`（`"white"` | `"lfsr-normal"` | `"lfsr-metallic"`）, `clockFreq`, `followNoteDuration`, `filterType`（`"highpass"` | `"bandpass"` | `"lowpass"`）, `filterFreq`（既定 `1200`）, `filterEndFreq`, `filterQ`, `decay`, `gain`（既定 `0.6`）, `burstOffsets`（連打オフセット秒配列）
- `metallic`: `freqs`（周波数配列）, `filterFreq`（既定 `3200`）, `decay`, `gain`（既定 `0.1`）

```jsonc
{
  "id": "tight-kit",
  "name": "Tight Kit",
  "type": "drum",
  "drum": {
    "gainScale": 1.0,
    "lanes": [
      {
        "id": "kick",
        "label": "Kick",
        "tone": {
          "waveform": "sine",
          "startFreq": 160,
          "endFreq": 45,
          "pitchDecay": 0.08,
          "decay": 0.18
        }
      },
      {
        "id": "cowbell",
        "label": "Cowbell",
        "tone": {
          "waveform": "square",
          "startFreq": 560,
          "endFreq": 540,
          "pitchDecay": 0.02,
          "decay": 0.14
        }
      }
    ]
  }
}
```

---

## ビジュアライザパックの構成（`visualizers/`）

Stage Mode の描画演出を JavaScript（ES Module）で自由に追加できます。ビジュアライザは `sandbox="allow-scripts"` の隔離 `iframe`（専用プロトコル `onkai-vis://`）上で実行されるため、**ファイルシステム・IPC（`window.onkai`）・外部ネットワーク・親画面の DOM には一切アクセスできない安全な環境** で動作します。

```text
visualizers/my-visualizer/
├── pack.jsonc         # 【必須】パックのメタデータ・依存テーマ・コンテキスト設定（.json も可）
├── index.js           # 【必須】描画エントリ（ESM）
└── helper.js          # 【任意】同一フォルダ内の相対 import（Three.js 同梱等も可）
```

### `pack.jsonc`

```jsonc
{
  "id": "my-visualizer",
  "name": "My Visualizer",
  "version": "1.0.0",
  "author": "Your Name",
  "description": "カスタム演出の説明文",
  "entry": "index.js", // 省略時 "index.js"（パック外参照・シンボリックリンク不可）
  "context": "2d", // "2d"（デフォルト）または "canvas"（WebGL2 / Three.js 向け）
  "requiredThemePackIds": ["minimal-dark"] // 任意：切替時に自動で有効・無効にするテーマパック ID
}
```

- 標準パック（`minimal-flow`, `studio-monitor`, `pixel-8bit-stage`）と同じ `id` を持つユーザーパックを配置すると、標準ビジュアライザを上書きできます。

### `index.js`（Canvas 2D / WebGL・Three.js 対応）

`export default` に描画関数または `{ init?, render, dispose? }` オブジェクトをエクスポートします。

```js
export default {
  init(target, api) {
    // 任意の初期化（省略可）
  },
  render(target, frame, preset, api) {
    // context: "2d" の場合、target は DPR スケーリング済みの CanvasRenderingContext2D
    // context: "canvas" の場合、target は HTMLCanvasElement（WebGL2 / Three.js 等を直接初期化可能）
  },
  dispose() {
    // 破棄時の後始末（省略可）
  }
}
```

- **`frame`**: `{ width, height, dpr, nowMs, currentTick, isPlaying, project, trackColors, waveform, frequency, ripples, theme }`
- **`preset`**: アクティブなテーマパックから合成された `VisualizerPreset`（`background`, `waveColor`, `gridColor`, `noteOpacity`, `rippleScale`, `showWaveform`）
- **`api`**: `{ PPQN, BEATS_PER_BAR, TICKS_PER_BAR, DRUM_LANES, getAudibleTrackIds, ticksToSeconds, pitchToVisualYRatio, drawRoundedRect }`
- **Three.js 等の 3D ライブラリを使う場合**:
  1. `pack.jsonc` に `"context": "canvas"` を指定します。
  2. 外部 CDN からの読み込みはセキュリティ上ブロックされるため、`three.module.min.js` をパックフォルダに同梱して `import * as THREE from './three.module.min.js'` とするか、バンドラ（Vite / esbuild 等）で 1 本の `index.js` にまとめて配置します。
  3. `init(canvas)` 内で `new THREE.WebGLRenderer({ canvas, antialias: true })` のように初期化し、`render(canvas, frame)` 内で描画します。
