# AI の利用に関する作業記録（実験3と 2026-12-01 の発表資料）

大学の規定に従って AI の利用を開示できるように、AI が行った作業と、人が確認すべき点を記録する。

| 項目 | 内容 |
|---|---|
| 利用した AI | Claude（Anthropic）。Claude Code（エージェント）として、このリポジトリの作業ブランチ上で実行 |
| 作業日 | 2026-11-30（JST） |
| 依頼者 | 本研究の学生（依頼文で研究テーマ、仮説、数式案、実験条件、資料の構成を指定） |
| 作業ブランチ | `research/fork-delay-hashpower`（main へのマージは依頼者の確認後） |

## AI が行った作業

| 作業 | 内容 | 成果物 |
|---|---|---|
| 文献の取得と確認 | Yellow Paper（Berlin 版）、Decker & Wattenhofer (2013)、BlockSim の論文、Barucca ら（arXiv 版）の PDF を取得し、本文を抽出して式番号・ページ・数値を確認した。PNAS Nexus の出版版と BlockSim の論文 HTML は、Web 取得用のサブエージェントで書誌情報を確認した | `docs/references-survey.md` |
| 公開コードの確認 | BlockSim（603361d）、Flow Design（337a53a）、Yellow Paper リポジトリ（efc5f9a）を取得して読んだ。BlockSim のライセンスの有無を確認した | 同上 |
| 数理モデルの確認 | 依頼文の式を独立に導出し直し、式の分類（文献の式／導出／標準／定義）を付けた。依頼文の式に誤りは見つからなかった。平均遅延に 3.2 s（発見者を含む）を使う判断をした | `docs/fork-model.md`、`docs/fork-model-traceability.md` |
| 実装 | 実験スクリプトとテストを作成した（標準ライブラリだけ。グラフに matplotlib） | `experiments/fork_probability.py`、`tests/test_fork_probability.py` |
| 実験の実行 | `just exp-fork` を実行した（各ケース 100 万回、シード 42）。乱数シードと条件は結果を見て変更していない | `data/results/fork_probability_*`、`docs/figures/fork_*` |
| 補助実験の追加 | 受信時刻の割り当て 24 通り（依頼文にない、AI の判断で追加） | 同上 |
| 資料の作成 | Flow Design のトークンを使って PowerPoint を生成し、全ページをレンダリングして確認・修正した | `docs/presentation/` |
| 解説・想定質問 | 発表者向けの解説と想定質問を作成した | `docs/presentation/発表者向け解説.md`、`想定質問と回答.md` |
| レビュー | 数学・研究内容と、デザイン・読みやすさを、別々のサブエージェントに独立にレビューさせ、指摘を修正した | このファイルの「レビュー」 |

## 人が確認すべき点

1. **原文の確認**: 引用した 2 つの英文（Decker & Wattenhofer p.7・p.8）と式番号を、自分で PDF を開いて確認する。
2. **導出を自分で再現する**: `docs/fork-model.md` の 3 の途中計算を紙で追う。
3. **実験の再実行**: `just exp-fork` を実行し、`data/results/fork_probability_summary.json` の値が資料と同じになることを確認する（同じシードなら同じ値になる）。
4. **大学の規定**: AI の利用の開示方法（どこに、どの程度書くか）は、所属する大学・研究室の規定を確認する。この記録は規定の内容を確認していない。
5. **未確認事項**: `docs/fork-model-traceability.md` の「5. 未確認の事項」。

## レビュー

レビューの結果と対応は、作業の最後に追記する。
