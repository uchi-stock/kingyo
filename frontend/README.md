# frontend

金魚掬いアプリのフロントエンド（React 19 + Vite + TypeScript + Bootstrap 5.3）。

リポジトリはnpm workspaces構成（`frontend/` + `backend/`）のため、依存の
インストールはリポジトリのルートで行う。ランキングの記録・表示は
バックエンドAPI（`backend/`）を使い、フロントエンド単体では完結しない。

```sh
# リポジトリのルートで
npm install
npm run dev --workspace frontend
```

`frontend/` の中でも、以下のスクリプトを実行できる。

```sh
npm run dev      # 開発サーバー
npm run lint     # ESLint + stylelint
npm test         # vitest
npm run build    # 型検査 + ビルド
npm run preview  # ビルド結果のローカル確認
```

## ディレクトリ構成

- `src/components/`: 画面部品（ポイ・金魚・カメラ背景・ランキング表示など）
- `src/goldfish/`: 金魚の泳ぎ・逃げ・当たり判定
- `src/motion/`: ポイ操作の入力変換（傾き・すくい動作）
- `src/camera/`: 背面カメラ映像の取得
- `src/audio/`: 効果音の再生とオン・オフ設定の保存
- `src/haptics/`: 掬えたときの振動
- `src/ranking/`: ランキングの取得・投稿と経過時間の計測
- `public/`: PWAマニフェストと、Service Workerのプロダクト固有設定
  （`sw-config.js`。Service Worker本体はdev-standards共有物のsymlink）
