# CLAUDE.md — 家計簿ビュー

kakeibo の閲覧専用アプリ。流れ: kakeibo → 同期先(kakeibo の `sync/Code.gs`)→ 閲覧専用の窓口(`gateway/Code.gs`)→ `index.html`

- `index.html` — 画面。1ファイル、ビルドなし。窓口を5秒ごとに読む。kakeibo と localStorage を共有するのでキーは `aykyosan_view` だけを使う
- `gateway/Code.gs` — 利用者が自分の Apps Script に貼る。同期URLを知っているのはここだけ
- `test/compare.js` — 窓口と kakeibo の計算の一致を確認
- 開いたとき・画面に戻ったときに `checkUpdate()`。公開中の `Last-Modified` が `document.lastModified` より新しければ、`#ID` を保って開き直す(引っぱって更新は利用者の希望で廃止)

## 決まりごと
- **kakeibo の同期URLは読み書きできる。** 見る人の端末・共有リンク・エラー文・このリポジトリに出さない。閲覧用の窓口のURLもリポジトリに書かない
- 見る人に返す項目は `summarize()` で決める。支出・予定支出の品目と用途は返す(2026年12月に利用者が希望)。収入の額と品目は返さない
- `Code.gs` の後半は kakeibo の計算の写し。kakeibo 側の計算を変えたら写し直し、`node test/compare.js <kakeiboのindex.html>` を通し、利用者に Apps Script の更新も頼む
- 共有リンクは kakeibo の設定からだけコピーできるようにする。ビューに共有や接続先変更のボタンを置かない(利用者の希望。接続先は新しい共有リンクを開くと替わる)。`#ID` はホーム画面に追加したときに必要なので、アドレスからは消さない
- 表示は今月分〜再来月分。今月分は応答のいちばん上、残りは `next[]`。窓口は利用者が手で更新するので、画面は前の版の応答(`next` や `items` なし)でも動くようにする
- 「いまの手持ち(口座+財布)」は今月分の kakeibo の `onHand + wallet`(手持ちの合計)。どの月でも同じ額を出す。口座と財布の内訳は返さない(来月以降の `next[]` に残高を入れると財布の額だけになるので、入れない)。`withWallet` がない前の版の窓口では「いまの口座残高」と出す、「支出の合計」は `spent + paidTotal`
