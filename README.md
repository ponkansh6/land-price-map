# 地価マップ

日本の地価を地図で確認するための Next.js アプリです。現在は起動確認用のトップページのみです。

## ローカル開発

Node.js 24.22.1 と pnpm 11.9.0 を使用します。pnpm が未導入の場合は `npm install --global pnpm@11.9.0` で導入できます。

```sh
pnpm install --frozen-lockfile
pnpm dev
```

[トップページ](http://127.0.0.1:3000) を開きます。画面の編集は `src/app/page.tsx` から始めます。

現時点では環境変数は不要です。ローカルの設定は Git 管理外の `.env.local` に保存し、秘密情報をブラウザに公開する `NEXT_PUBLIC_` 付きの変数には入れないでください。

## 検証

`pnpm verify` で GitHub Actions と同じ検証をまとめて実行できます。

| コマンド            | 内容                                       |
| ------------------- | ------------------------------------------ |
| `pnpm format`       | Oxfmt で整形                               |
| `pnpm format:check` | 整形の確認                                 |
| `pnpm lint`         | Oxlint による静的解析                      |
| `pnpm type-check`   | Next.js の型生成と TypeScript の型チェック |
| `pnpm test`         | Vitest の単体テスト                        |
| `pnpm test:watch`   | 変更時にテストを再実行                     |
| `pnpm build`        | 本番ビルド                                 |
| `pnpm start`        | ビルド済みアプリの起動                     |
