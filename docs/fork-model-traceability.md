# 数式・コード・実験条件・出典の対応表（実験3）

「この式はどこから出てきたのか」「なぜこのコードを書いたのか」「なぜこの実験条件なのか」に答えるための対応表。導出の詳細は [fork-model.md](fork-model.md)、文献とコードの調査記録は [references-survey.md](references-survey.md) にある。

ページ番号は、次の PDF のページ（印刷されたページ番号）である。

- Yellow Paper: Berlin version 934279c（2022-04-07）。`https://ethereum.org/content/developers/tutorials/yellow-paper-evm/yellow-paper-berlin.pdf`（全 41 ページ）
- Decker & Wattenhofer: 著者版 PDF `https://www.dpss.inesc-id.pt/~ler/docencia/rcs1314/papers/P2P2013_041.pdf`（全 10 ページ。IEEE Xplore 版のページ番号との一致は未確認）

## 1. 数式の出典の分類

分類の意味:

- **文献の式**: 参考文献に直接書かれている式
- **文献から導出**: 参考文献の式から、本研究で導いた式
- **標準的な確率論**: 確率論・統計学の教科書的な結果
- **本研究の定義**: 今回の実験のために定義した変数・仮定

| No. | 数式 | 分類 | 出典・根拠 | スライド | コード |
|---|---|---|---|---|---|
| E1 | n ≤ 2^256 / H_d | 文献の式 | YP Sec. 11.5 式(187)（p.16）。同じ条件が Sec. 4.3.4 式(55)（p.7） | p8 | なし（既存の `mining.py` は先頭の 0 の個数による同じ形の条件） |
| E2 | p ≈ 1/H_d | 文献から導出 | E1 と「n が 0〜2^256−1 に一様分布」という仮定。YP は式(55)の直後で、[0, 2^64) の一様分布のもとで期待時間が H_d に比例すると記述（p.7） | p8 | なし |
| E3 | λ = h p、T = 1/λ | 標準的な確率論（ベルヌーイ試行のポアソン近似）。T = 600 s は Bitcoin の値 | — | p8 | `block_rate = 1.0 / block_interval` |
| E4 | λ_i = h_i p = λ w_i、w_i = h_i / h | 文献から導出（w_i は本研究の定義） | E3 をマイナーごとに適用。BlockSim の `Consensus.Protocol` も同じ形（付録B） | p8 | `block_rate * m.share` |
| E5 | P(X_i ≤ t) = 1 − e^(−λ_i t) | 標準的な確率論 | 指数分布の分布関数 | p8 | `rng.expovariate(rate)` |
| E6 | P_b = Pr[X_b < t + 1 \| X_b ≥ t] ≈ 1/600 | 文献の式 | Decker & Wattenhofer 式(1), Sec. IV-B（p.6） | p5（発表者ノート） | なし |
| E7 | Pr[F ≥ 1] = 1 − (1 − P_b)^∫₀^∞(1 − f(t))dt | 文献の式 | Decker & Wattenhofer 式(2), Sec. IV-B（p.7） | p5 | `fork_probability_discrete()` |
| E8 | 1 − (1 − 1/633.68)^11.37 ≈ 1.78% | 文献の式 | Decker & Wattenhofer 式(3), Sec. IV-C（p.8） | p4 | テスト `test_decker_discrete_and_continuous_forms_are_close` で数値を再計算 |
| E9 | f(t) = E[I(t)]·n⁻¹ | 文献の式 | Decker & Wattenhofer Sec. IV-B（p.7） | p9 | `uninformed_area_uniform()`、`uninformed_fraction(weighted=False)` |
| E10 | P(F ≥ 1) = 1 − exp[−λ∫₀^∞(1 − f(t))dt] | 文献から導出（連続時間の表現） | E7 で 1 秒刻みを細かくした極限（非一様ポアソン過程） | p5, p10 | `fork_probability()` |
| E11 | f_w(t) = Σ w_i I_i(t) | 本研究の定義 | — | p9 | `uninformed_fraction(weighted=True)` |
| E12 | ∫₀^∞(1 − f_w)dt = Σ w_i t_i | 文献から導出 | Σ w_i = 1 と ∫(1 − I_i)dt = t_i | p10 | `uninformed_area_weighted()`、テスト `test_weighted_area_equals_integral_of_uninformed_fraction` |
| E13 | P(F ≥ 1) = 1 − exp(−λ Σ w_i t_i) | 文献から導出 | E10 に E11・E12 を代入 | p10 | `fork_probability(uninformed_area_weighted(...))` |
| E14 | w_i = 1/N ⇒ Σ w_i t_i = (1/N) Σ t_i | 文献から導出 | E13 が均等な場合に E10 に戻る | p10 | テスト `test_equal_shares_make_both_models_identical` |
| E15 | P(F = 0) = Π P(X_i ≥ t_i) | 標準的な確率論 | 独立な事象の積 | p10 | `simulate()` が数える事象そのもの |
| E16 | Wilson のスコア区間（95%） | 標準的な確率論（統計） | 二項分布の割合の区間推定 | p13 | `wilson_interval()` |
| E17 | z = (p̂ − p) / √(p(1−p)/n) | 標準的な確率論（統計） | 中心極限定理による正規近似 | p13（ノート） | `z_score()` |

**原論文に書かれていないもの**（文献の式として扱わない）: E2（一様分布の仮定）、E10（連続時間の表現）、E11〜E14（重み付け）、E15。

## 2. 実験条件の根拠

| 条件 | 値 | 根拠 | 分類 |
|---|---|---|---|
| 平均ブロック生成間隔 T | 600 s | Bitcoin の目標値。Decker & Wattenhofer Sec. II-B（p.3）「平均して 10 分に 1 回」、式(1)の 1/600 | 文献の値 |
| マイナー数 | 5 | 変数の影響を比べるための仮想条件 | 本研究の定義 |
| 計算能力の占有率 | 表（ケース1〜3） | 仮想条件。合計 1（テストで確認） | 本研究の定義 |
| 受信時刻 | {0, 1, 3, 5, 7} s | 仮想条件。3ケースで集合と単純平均（3.2 s）を同じにする | 本研究の定義 |
| 発見者 | A（t_A = 0） | 条件付きの実験にするため | 本研究の定義 |
| 平均遅延 | 3.2 s（A を含む） | 原論文の f(t) が発見者を含む全ノードで定義されているため（E9） | 本研究の判断 |
| 試行回数 | 各 1,000,000 回 | p ≈ 0.5% で標準誤差 ≈ 0.007 pt。ケース間の差（≥ 0.13 pt）の 1/10 以下 | 本研究の判断 |
| 乱数シード | 42 | 依頼で指定された値。結果を見て変更していない。主結果は 3 ケースとも同じシード 42 から開始（共通乱数）。確認のため、シード 42 から `derived_seeds()` で作ったケースごとのシードでも実行した（独立な乱数列）。補助実験（24 通り）は独立な乱数列の結果を資料に使う | 指定 |
| 採掘時間の分布 | 指数分布 Exp(λ w_i) | E3〜E5 | 標準的な確率論 |

## 3. コードと処理の対応

| 処理 | 関数（`experiments/fork_probability.py`） | 対応する式 | テスト（`tests/test_fork_probability.py`） |
|---|---|---|---|
| 入力の検査（合計 1、範囲、重複） | `validate_miners()` | — | `test_shares_sum_to_one`、`test_invalid_shares_are_rejected` |
| 均等モデルの積分 | `uninformed_area_uniform()` | E9、E10 | `test_cases_share_the_same_delay_set_and_mean` |
| 重み付きモデルの積分 | `uninformed_area_weighted()` | E12 | `test_weighted_area_equals_integral_of_uninformed_fraction` |
| 分岐確率（連続時間） | `fork_probability()` | E10、E13 | `test_known_theoretical_values` |
| 分岐確率（原論文の離散形） | `fork_probability_discrete()` | E7 | `test_decker_discrete_and_continuous_forms_are_close` |
| モンテカルロ法 | `simulate()` | E4、E5、E15 | `test_zero_delay_gives_zero_probability`、`test_zero_share_miner_is_handled`、`test_same_seed_reproduces_results`、`test_simulation_counts_are_consistent`、`test_simulation_agrees_with_weighted_model`、`test_uniform_model_is_rejected_when_power_and_delay_are_correlated` |
| 信頼区間 | `wilson_interval()` | E16 | `test_wilson_interval` |
| 理論値との差 | `z_score()` | E17 | `test_simulation_agrees_with_weighted_model` |
| 補助実験（24 通り） | `assignment_sweep()` | E13 | `test_main_small` |

## 4. 数値の出典（スライドの数値）

| 数値 | 出典 |
|---|---|
| 1.69%（169 / 10,000） | Decker & Wattenhofer Sec. IV-A（p.6）。先行研究の観測値 |
| 1.78%、11.37 s、633.68 s | Decker & Wattenhofer 式(3), Sec. IV-C（p.8）、Sec. IV-C-1（p.7） |
| 中央値 6.5 s、平均 12.6 s | Decker & Wattenhofer Sec. III-B（p.5）。最初の通知からの時間 |
| 実験1の 4,239.8 回 / 4,096 回 | `data/results/pow_benchmark_summary.json`（既存の実験1） |
| 実験3のすべての値 | `data/results/fork_probability_summary.json`（スライドは build.js がこのファイルから読む） |

## 5. 未確認の事項

- Decker & Wattenhofer の式(3)の積分値 11.37 s と、同じ論文の平均受信時間 12.6 s（Sec. III-B）の関係。f(t) が受信時刻の分布関数なら ∫(1 − f)dt は平均受信時間に等しいはずだが、原論文は 11.37 s の求め方を詳しく書いていない。差の理由は確認できていない。
- IEEE Xplore 版（DOI 10.1109/P2P.2013.6688704）のページ番号。本対応表は著者版 PDF のページ番号を使った。
- PNAS Nexus 版（Barucca ら 2026）の本文の式番号。出版社のページは自動取得が拒否されたため、数式は arXiv:2411.10249v1（2024-11-15）で確認した。出版版で式番号や内容が変わっている可能性がある。
