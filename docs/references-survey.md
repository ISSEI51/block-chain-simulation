# 参考文献とソースコードの調査記録（実験3）

調査日: 2026-11-30（JST）。各文献は、下記の URL から取得した原文（PDF・HTML）を読んで確認した。原文を確認できなかった箇所は「未確認」と書いた。

## [1] Ethereum Yellow Paper（PoW 時代の仕様）

| 項目 | 内容 |
|---|---|
| 書誌 | Gavin Wood, *Ethereum: A Secure Decentralised Generalised Transaction Ledger*, Berlin version 934279c, 2022-04-07 |
| 取得元 | https://ethereum.org/content/developers/tutorials/yellow-paper-evm/yellow-paper-berlin.pdf（PDF 41 ページ。表紙の表記「BERLIN VERSION 934279c – 2022-04-07」） |
| 公式リポジトリ | https://github.com/ethereum/yellowpaper（確認時の HEAD: efc5f9a1f356cba376c978eedb63cb0363c2aa85、2025-02-04）。本研究は Berlin 版の PDF を使い、リポジトリの最新版の式番号は使っていない |

確認した箇所:

| 箇所 | 内容 | ページ |
|---|---|---|
| Sec. 4.3.4 Block Header Validity、式(55) | n ≤ 2^256/H_d ∧ m = H_m、(n, m) = PoW(H_n̸, H_n, d)。直後に "the expected time to find a solution is proportional to the difficulty, H_d" | p.7 |
| Sec. 4.3.4、式(56) | ヘッダの妥当性関数 V(H) の中に同じ条件 | p.8 |
| Sec. 11.5 Mining Proof-of-Work、式(187) | m = H_m ∧ n ≤ 2^256/H_d、(m, n) = PoW(H_n̸, H_n, d)。H_d は "the new block's difficulty value" | p.16 |

結論: 依頼文の「Section 11.5、式(187)」は、Berlin 版の原文と一致した。式(187)は Ethash（Ethereum 1.0 の PoW）の条件であり、現在の Ethereum（PoS、The Merge 以降）では使われていない。Yellow Paper は p ≈ 1/H_d を直接は書いていない（式(55)の直後は「[0, 2^64) の一様分布のもとで、解を見つける期待時間は H_d に比例する」）。本研究では「n が 0〜2^256−1 に一様分布」という仮定から導いた式として扱う（[fork-model-traceability.md](fork-model-traceability.md) の E2）。

## [2] Decker & Wattenhofer (2013)（中心となる先行研究）

| 項目 | 内容 |
|---|---|
| 書誌 | Christian Decker, Roger Wattenhofer, "Information Propagation in the Bitcoin Network," 13th IEEE International Conference on Peer-to-Peer Computing (P2P), 2013. DOI: 10.1109/P2P.2013.6688704 |
| 取得元 | https://www.dpss.inesc-id.pt/~ler/docencia/rcs1314/papers/P2P2013_041.pdf（10 ページ。各ページの下にページ番号 1〜10。IEEE Xplore 版のページ番号との対応は未確認） |

確認した内容:

| 確認事項 | 原文の内容 | 箇所 |
|---|---|---|
| 観測方法 | Bitcoin のプロトコルを実装した計測用ノードで多数のノードに接続した。中継はせず、ブロックの inv メッセージ（ブロックを受信・検証したという通知）を受け取った時刻を記録した。高さ 180,000 から 10,000 ブロックの期間 | Sec. III-B（p.4–5） |
| 伝播時間 | ノードがブロックを受信するまでの時間（ブロックの最初の通知からの時間 t_{b,j}。定義は p.4）の中央値 6.5 s、平均 12.6 s。40 s 後も 5% のノードが未受信 | Sec. III-B（p.5） |
| 観測された分岐率 | 10,000 ブロック中 169 回、r = 1.69% | Sec. IV-A（p.6） |
| 式(1) | P_b = Pr[X_b < t + 1 \| X_b ≥ t] ≈ 1/600（1 秒間にネットワーク全体でブロックが見つかる確率） | Sec. IV-B（p.6） |
| f(t) の定義 | I_j(t) = 0（t_j > t）、1（t_j ≤ t）、I(t) = Σ_{j∈V} I_j(t)、f(t) = E[I(t)]·n⁻¹。発見者 o は t_{i,o} = 0（Sec. III-B, p.4） | Sec. IV-B（p.7） |
| 式(2) | Pr[F ≥ 1] = 1 − (1 − P_b)^∫₀^∞(1−f(t))dt。F は伝播中に見つかる競合ブロックの数 | Sec. IV-B（p.7） |
| 均等の仮定 | "Notice that this last step requires the simplifying assumption that the probability of node finding a block is distributed uniformly at random among all nodes." | Sec. IV-B（p.7、式(2)の直後） |
| λ の推定 | ブロックのタイムスタンプから λ = 0.001578（1/λ = 633.68 s）、最初の通知の時刻から λ = 0.001576（1/λ = 634.17 s） | Sec. IV-C-1（p.7） |
| 式(3)・理論値 | 1 − (1 − 1/633.68)^11.37 ≈ 1.78%。観測値 1.69% を約 5% 上回る | Sec. IV-C（p.8） |
| 著者が述べる限界 | "The slightly higher predicted probability is possibly due to the assumption that the computational power is uniformly distributed over all nodes in the network." | Sec. IV-C（p.8） |
| そのほかの限界 | すべての分岐を観測するには全ノードへの接続が必要で、到達できないノードがあるため観測値は近似（Sec. IV-A, p.6）。分岐の大きさが 1 ノードだけの場合がある（information eclipsing, Sec. III-D） | p.5–6 |
| 改良後 | 中継の改良で分岐率が 1.69% から 0.78% に減った | Sec. V-D（p.9） |

注意点:
- 式(3)の 11.37 s（∫(1 − f)dt）と Sec. III-B の平均 12.6 s の関係は、原論文に説明がなく、確認できていない。
- BlockSim の論文の Table 4 は、Decker & Wattenhofer の観測値を 1.68% と記載しているが、原論文は 1.69% である。本研究は原論文の値を使う。

## [3] BlockSim（論文と公開コード）

| 項目 | 内容 |
|---|---|
| 書誌 | Maher Alharby, Aad van Moorsel, "BlockSim: An Extensible Simulation Tool for Blockchain Systems," *Frontiers in Blockchain* 3:28, 2020（published 09 June 2020）. DOI: 10.3389/fbloc.2020.00028 |
| 取得元 | https://www.frontiersin.org/journals/blockchain/articles/10.3389/fbloc.2020.00028/full（PDF 版 16 ページも取得） |
| コード | https://github.com/maher243/BlockSim（ブランチ master、コミット 603361dab49101cdd820dbfd86e19536d841cbae、2022-03-26） |
| コードのライセンス | リポジトリに LICENSE ファイルがない。GitHub API の `license` も null（2026-11-30 確認）。論文は CC BY（PDF p.16 の Copyright の記載）だが、これは論文のライセンスであり、コードには適用されない |

**判断**: ライセンスが示されていないコードは、著作権者の許諾なしに複製・改変できないと扱う。本研究ではコードを転用せず（コピー・改変していない）、論文と同じ数理モデルの考え方だけを参考にした。

論文で確認した内容:

| 内容 | 箇所 |
|---|---|
| 採掘はベルヌーイ試行で、試行回数が多いので連続時間のポアソン過程に収束し、ブロック間の時間は指数分布に従う | Sec. 5.1 Consensus Layer（PDF p.9） |
| ネットワーク層は、ノード間の情報の伝播を時間遅延だけでモデル化できる | Sec. 3.2（PDF p.4）、Sec. 4.3（PDF p.9） |
| ノードにハッシュパワーの属性を追加し、ブロックを作らない通常のノードはハッシュパワーを 0 にできる | Sec. 5.1 Network Layer（PDF p.9） |
| Decker & Wattenhofer の条件（Binterval 600 s、Bdelay 12.6 s）で stale rate 1.73 ± 0.09% を得た（観測値の欄は 1.68%） | Sec. 6.2、Table 4（PDF p.11） |

コードで確認した内容（パスは `Models/` 以下）と、本研究のコードとの対応:

| BlockSim のファイル・関数（行） | 処理 | 本研究（`experiments/fork_probability.py`）での扱い |
|---|---|---|
| `Bitcoin/Consensus.py` `Consensus.Protocol`（13–17 行） | `hashPower = miner.hashPower/TOTAL_HASHPOWER`、`random.expovariate(hashPower * 1/p.Binterval)` で採掘時間を生成 | 同じ考え方。`simulate()` で `rng.expovariate(block_rate * m.share)`（λ_i = λ w_i）。コードは独自に書いた |
| `Bitcoin/BlockCommit.py` `generate_next_block`（70–73 行） | `if node.hashPower > 0:` のときだけ次の採掘を予定する | 計算能力 0 のマイナーは乱数を生成しない（`if m.share > 0`） |
| `Bitcoin/BlockCommit.py` `receive_block`（43–67 行） | 受信したブロックが最新ならチェーンに追加し、`generate_next_block` で新しい採掘を始める | 受信時刻 t_i 以降は競合ブロックを作らない（X_i < t_i だけを数える） |
| `Bitcoin/BlockCommit.py` `propagate_block`（80–84 行） | 発見者以外の全ノードに、それぞれ独立に遅延を生成して受信イベントを予定する | 発見者からの受信時刻 t_i を直接与える（一段の伝播） |
| `Network.py` `Network.block_prop_delay`（7–8 行） | 遅延を `random.expovariate(1/p.Bdelay)`（平均 Bdelay の指数分布）で生成 | **違い**: 本研究は受信時刻を固定値で与える |
| `Bitcoin/Consensus.py` `Consensus.fork_resolution`（23–50 行） | 最長チェーンで分岐を解決する | **違い**: 本研究は分岐の解決を扱わない |
| `InputsConfig.py`（model 1、44–64 行） | Binterval = 600、Bdelay = 0.42、3 ノード（50, 20, 30%） | 600 s は同じ値。占有率と遅延は本研究の仮想条件 |

注: 論文の Sec. 4.3（PDF p.9）は「遅延はユーザーが設定する時間遅延」と書いているが、確認したコードでは遅延は平均 Bdelay の指数分布の乱数である。

## [4] Barucca, Campajola & Xu（関連研究）

| 項目 | 内容 |
|---|---|
| 書誌 | Paolo Barucca, Carlo Campajola, Jiahua Xu, "How the interplay between power concentration, competition, and propagation affects the resource efficiency of distributed ledgers," *PNAS Nexus* 5(5), pgag135, 2026（published 26 May 2026）. DOI: 10.1093/pnasnexus/pgag135 |
| 出版版の確認 | https://academic.oup.com/pnasnexus/article/5/5/pgag135/8691350 の書誌情報・Abstract・Introduction は、Web 取得用のエージェント経由で確認した。本文の Results・Methods は取得できなかった（出版社のサイトが自動取得を拒否）。**出版版の式番号は未確認** |
| 数式の確認 | arXiv:2411.10249v1（2024-11-15、同じタイトル・著者）の PDF を取得して確認した |

arXiv v1 で確認した内容:

- 各マイナー i のハッシュレート λ_i（単位時間あたりのブロック数）が異なり、採掘時間は指数分布。全員が同時に採掘を始めると仮定する（p.4–5）。
- 2 番目に速いマイナーとの時間差が伝播時間 Δ₀ 以下となる確率 C(Δ₀|{λ_i}) = 1 − Σ_i λ_i e^(−Δ₀ Σ_{j≠i} λ_j) / Σ_i λ_i（式(6)、p.5）。全員に同じ Δ₀ を与える。
- 小さい Δ₀ では C ≈ Δ₀ Λ (1 − HHI)（HHI はハッシュレートの集中度、式(7)・(8)）。
- Decker らについて "with the assumption that the computational power is uniformly distributed" と紹介している（p.2）。
- 結論: ハッシュレートの集中は分岐率を下げる。限界として、プール内の動き、ハッシュレートを一定とした仮定、全員が同時に採掘を始める仮定を挙げている（p.9）。

本研究との関係: 本研究の条件付きの式で全員の受信時刻を Δ₀ とし、発見者について w_k で平均すると、arXiv v1 の式(6)と同じ形になる（[fork-model.md](fork-model.md) の 6）。計算能力の偏りと伝播を同時に扱う数理モデルは既に存在する。本研究は新規のモデルを主張せず、Decker & Wattenhofer の均等の仮定を変えた数値実験と、モデルの適用範囲の検討として位置づける。

## Flow Design（資料のデザイン）

| 項目 | 内容 |
|---|---|
| リポジトリ | https://github.com/ISSEI51/flow-design |
| 参照したコミット | 337a53aa6cbe6704cfcde623661f10bc598f5724（2026-11-30） |
| 参照したもの | README（デザイン思想、8 つの設計原則、8 つの美的基準、8 つの設計ステップ、避けるべきパターン）、`docs/web/tokens.md`（色・文字・角丸・余白のトークン）、`docs/web/components/chart.md`（グラフの色と線種） |
| 資料への適用 | `docs/presentation/src/tokens.js` に値と出典を記載。色: foreground #202020、muted-foreground #6e6e6e、border #e5e5e5、border-strong #8a8a8a、chart-1 #2563eb（実験値）、chart-3 #d0620c（重み付きモデル）、chart-2 #134e4a（マイナー A）、chart-4 #4c1d95（マイナー B）。グラフは chart.md に従い、色だけでなく線種（実線・破線）とラベルで区別した |
| 変更 | Flow Design のリポジトリには変更を加えていない |

## 使わなかった・確認できなかった資料

- Nakamoto の Bitcoin 論文: 600 s の出典としては、読んで確認した Decker & Wattenhofer の記述（Sec. II-B, IV-B）を使い、Nakamoto 論文は引用していない。
- IEEE Xplore 版の Decker & Wattenhofer（ページ番号の対応）: 未確認。
