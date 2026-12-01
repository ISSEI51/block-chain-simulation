# 卒業論文の章構成と根拠の対応

章構成案・証拠マップ。研究結果の要約は [研究概要](research-overview.md) と [考察](discussion.md)。

| 章 | 説明すること | 使う根拠・式・図 |
|---|---|---|
| 1 背景と研究課題 | 発見と伝播の時間差、人数平均と採掘力による重み付け | [文献](references.md) のDW §III–IV、未受信割合図、実験2の早着・遅着の定義 |
| 2 先行研究 | PoW仕様、伝播測定、指数モデル、異質マイナー | YP Eq. (55), (187)、DW Eq. (1)–(3)、BS §5.1・Table 4、BCX Eq. (6)–(8)とFig. 3 |
| 3 数理モデル | 幾何から指数、発見率、固定遅延、ガンマ期待値、発見者混合、統計式 | [導出](mathematical-model.md) と [数式・コード対応](code-provenance.md)、Wilson原論文とNIST |
| 4 実験計画と再現手順 | 条件、仮説、n、シード、受信行列、比較の単位 | [事前設計](experiment-design.md)、TOML、[環境・設定ハッシュ](../../data/results/fork-study/metadata.json)、[再現ログ](../../data/results/fork-study/reproduction.log) |
| 5 実験結果 | 実験1〜8、差と統計的整合、精度 | [結果・図一覧](experiment-results.md)、予備のケースと順列、集中・分散・発見者・生成間隔・残差のPDF、条件CSV |
| 6 考察と結論 | 仮説ごとの結果、成立範囲、実測との違い | [考察](discussion.md)、DW Eq. (3)の再計算、共通遅延でBCX Eq. (6)に縮約すること |
| 付録 | ロジック、テスト、出典別のコード、AI利用の記録 | [実装根拠](code-provenance.md)、[コード解説](code-guide.md)、[レビュー](review.md)、[AI利用履歴](../ai-usage-log.md) |

主張の中心は「同じ平均遅延でも誰がいつ受信するかで、同じ親を持つ競合ブロックの発生確率が変わる」。集中の影響は早着・遅着で逆になり得る。変動と発見者の影響は、それぞれ期待値と条件付き確率の加重和で説明する。
