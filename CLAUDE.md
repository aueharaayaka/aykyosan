# CLAUDE.md — 家計簿ビュー

kakeibo の閲覧専用アプリ。流れ: kakeibo → 同期先(kakeibo の `sync/Code.gs`)→ 閲覧専用の窓口(`gateway/Code.gs`)→ `index.html`

- `index.html` — 画面。1ファイル、ビルドなし。窓口を5秒ごとに読む。kakeibo と localStorage を共有するのでキーは `aykyosan_view` だけを使う
- `gateway/Code.gs` — 利用者が自分の Apps Script に貼る。同期URLを知っているのはここだけ
- `test/compare.js` — 窓口と kakeibo の計算の一致を確認

## 決まりごと
- **kakeibo の同期URLは読み書きできる。** 見る人の端末・共有リンク・エラー文・このリポジトリに出さない。閲覧用の窓口のURLもリポジトリに書かない
- 見る人に返す項目は `summarize()` で決める。品目・用途・収入の額は返さない
- `Code.gs` の後半は kakeibo の計算の写し。kakeibo 側の計算を変えたら写し直し、`node test/compare.js <kakeiboのindex.html>` を通し、利用者に Apps Script の更新も頼む
- 「口座残高」は kakeibo の `onHand`(残金)、「支出の合計」は `spent + paidTotal`
