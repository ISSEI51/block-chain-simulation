# 数式・コードの対応と実装の出自

文献略号は [参考文献](references.md)。既存コードの対応表は [予備実験の追跡表](../fork-model-traceability.md)。

| 数式・処理 | 分類・根拠 | 実装・採用理由 |
|---|---|---|
| 条件 n≤2²⁵⁶/H_d、digestの一致 | 公式仕様 YP Eq. (55), (187) | 数理導出のみ。教育CLIの [meets_difficulty](../../src/blockchain/mining.py) はSHA-256の先頭ゼロ判定で成功確率は理想化で16⁻ᵈ。Ethashのビット列や難易度式を実行する必要はない。 |
| q、幾何分布、ポアソン近似、λᵢ=wᵢ/T | 仕様から導出＋標準確率論 MIT、BS §5.1、BCX Eq. (1) | [simulate](../../src/blockchain/fork_monte_carlo.py) の `Exp(1)×T/w`。CPUでハッシュ列を計算せず、異なる率の待ち時間を秒で直接生成する。 |
| w の合計、正しい発見者、自己遅延0 | 独自条件の検証 | [ForkWindow](../../src/blockchain/fork_model.py) が、行の長さ、非負有限性、占有率、変動係数を決める。固定は有効発見者の1行、混合は全行。 |
| 未受信面積 A、1−exp(−A/T) | DW Eq. (1)–(3) から連続化・本研究の導出 | [conditional_probability](../../src/blockchain/fork_model.py) の `exposure` と `-expm1`。浮動小数の小さな確率での桁落ちを減らす。予備実験は [uninformed_area_uniform、uninformed_area_weighted、fork_probability_discrete](../../experiments/fork_probability.py)。 |
| ガンマ遅延の期待値、Jensen | Gと本研究の導出。指数の場合はBS公開実装を発想の参照にした | 理論の `log1p` は解析積分の丸め誤差を抑える。試行では `gammavariate(shape, scale)` で実際に時刻を生成する。 |
| 発見者の全確率、共通遅延の縮約 | 標準確率論、BCX Eq. (6) は特別な場合 | `conditional_rows`、`fork_probability` の加重和。試行では `Random.choices` と累積占有率で発見者を抽選。 |
| Y=1{ある Xᵢ<tᵢ} | 本研究の測定定義、DW §IV-Bの競合の着想 | `simulate` の時刻比較。早期終了は最初の競合で判定が確定するため。 |
| Wilson区間・標準誤差・一括点検 | W・NIST、標準統計 | 既存 `wilson_interval` を再利用。 [statistics_row、family_check](../../experiments/fork_study.py) が差、標準誤差、補正済み閾値を算出。 |
| 設定、シード、集合とレプリカ管理 | 本研究の独自実装 | [fork_study.py](../../experiments/fork_study.py) の `conditions` と `run`。TOMLを保存し、条件と乱数列を照合可能にする。 |
| CSV・JSON、PNG・PDF | 一般的な入出力。既存 `write_csv` とMatplotlib、FDの配色原則 | [plot_fork_study.py](../../experiments/plot_fork_study.py)。集計のデータを再読込し、理論は線、実験は点、区間を誤差棒で表す。 |

## BlockSim固定コミットと対応

リポジトリ `https://github.com/maher243/BlockSim` の `603361dab49101cdd820dbfd86e19536d841cbae`。当該ツリーにLICENSE/COPYINGが見当たらず、取得時のGitHub APIはライセンスをnullと報告。論文本文はCC BY。下表は比較とアルゴリズムの参照で、コードの直接転用は0件。

| 固定コード | 確認箇所と本研究での適用 |
|---|---|
| [Models/Bitcoin/Consensus.py L13–17, Protocol](https://github.com/maher243/BlockSim/blob/603361dab49101cdd820dbfd86e19536d841cbae/Models/Bitcoin/Consensus.py#L13-L17) | 総ハッシュパワーで正規化し、Exp(w/T)を生成。新実装は検証済みの w を受け取り、単位レートを尺度変換する。 |
| [Models/Bitcoin/BlockCommit.py L70–73, generate_next_block](https://github.com/maher243/BlockSim/blob/603361dab49101cdd820dbfd86e19536d841cbae/Models/Bitcoin/BlockCommit.py#L70-L73) | 正の能力でのみ採掘を予定。新実装では候補から0のマイナーを外す。 |
| [Models/Bitcoin/BlockCommit.py L43–67, receive_block](https://github.com/maher243/BlockSim/blob/603361dab49101cdd820dbfd86e19536d841cbae/Models/Bitcoin/BlockCommit.py#L43-L67) | 親がローカル先端なら追加する。親が異なる場合はチェーンが長くなるときに更新・再予定する。予備資料の「最新なら」の詳細。今回の関数が比較するのは、元の親を採掘中に受信より先に成功したかどうか。 |
| [Models/Bitcoin/BlockCommit.py L80–84, propagate_block](https://github.com/maher243/BlockSim/blob/603361dab49101cdd820dbfd86e19536d841cbae/Models/Bitcoin/BlockCommit.py#L80-L84)・[Models/Network.py L7–8, block_prop_delay](https://github.com/maher243/BlockSim/blob/603361dab49101cdd820dbfd86e19536d841cbae/Models/Network.py#L7-L8) | 発見者を除く全受信先に指数遅延を個別に生成。実験5の独立・c=1が分布形で対応。受信先別平均、ガンマ族、共通倍率を追加した。 |
| [Models/Bitcoin/Consensus.py L23–50, fork_resolution](https://github.com/maher243/BlockSim/blob/603361dab49101cdd820dbfd86e19536d841cbae/Models/Bitcoin/Consensus.py#L23-L50)・[Statistics.py L28–41, blocks_results](https://github.com/maher243/BlockSim/blob/603361dab49101cdd820dbfd86e19536d841cbae/Statistics.py#L28-L41) | 最大チェーン長を用い、同長候補では先端を採掘したマイナーの出現頻度で処理する。総生成−正規ブロックでstaleを集計。本研究の観測を分岐の初回発生に限るため、枝選択機構は採用していない。 |

## 実装選択と代替

- 解析計算だけで固定遅延とガンマ族の値は求まる。モンテカルロで有限標本の誤差と、発見者・遅延標本を含めた事象判定との整合を調べる。分岐確率を直接二項乱数に渡す方法は分布だけを再現するため、時刻比較を検証できない。
- 採掘の当たり番号をハッシュで再現する方法は教育用実験で使う。ここでは成功率が小さい状況を多数回比較するため、指数時計で同じ確率論の極限を用いる。事象キューを用いる連続ネットワークでは枝選択や次の高さまで再現できるが、今回の対象である初回競合には1窓の比較で足りる。
- 受信先別のガンマ形状は平均を保ちながら変動を変えられ、指数分布を含み解析と照合できる。分散は実測から当てはめていない。採掘・遅延標本の生成は標準ライブラリで行い、図は既存のplot extraを使用する。
- 乱数は再実行できるよう固定。独立性はモデル上の仮定で、Pythonの決定的疑似乱数の別シードは実用的な実装。試行数と複数比較基準は [事前計画](experiment-design.md) を参照。
