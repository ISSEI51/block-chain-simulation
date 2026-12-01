# 参考文献と原典の確認記録

2026-12-01（JST）確認。既存の調査は [予備実験の文献記録](../references-survey.md) に保存。本資料では原典と最終実験を結び付ける。ページは各版の印刷ページ。

| ID | 書誌と利用箇所 | 原典 |
|---|---|---|
| YP | G. Wood, *Ethereum: A Secure Decentralised Generalised Transaction Ledger*, Berlin 934279c, 2022-04-07。§4.3.4 pp.7–8、Eq. (45)–(52), (55)–(56)、§11.5 p.16 Eq. (187)。 | [Berlin版PDF](https://ethereum.org/content/developers/tutorials/yellow-paper-evm/yellow-paper-berlin.pdf), [公式ソース固定コミット](https://github.com/ethereum/yellowpaper/tree/934279c87ab7e58c4d06f4042642afcfdab1f412) |
| ETH | 公式 Ethash 解説。Hashimoto の最終 Keccak-256 出力の裏付け。EIP-3675 は Ethereum Mainnet の合意方式移行の仕様。 | [Ethash](https://ethereum.org/developers/docs/consensus-mechanisms/pow/mining/mining-algorithms/ethash/), [EIP-3675](https://eips.ethereum.org/EIPS/eip-3675) |
| DW | C. Decker, R. Wattenhofer, “Information Propagation in the Bitcoin Network,” IEEE P2P 2013, pp.1–10, DOI 10.1109/P2P.2013.6688704。§III-B、§IV-A–C。 | [著者所属のPDF](https://tik-db.ee.ethz.ch/file/49318d3f56c1d525aabf7fda78b23fc0/), [取得した同論文PDF](https://www.gsd.inesc-id.pt/~ler/docencia/rcs1314/papers/P2P2013_041.pdf), [DOI](https://doi.org/10.1109/P2P.2013.6688704) |
| BS | M. Alharby, A. van Moorsel, “BlockSim: An Extensible Simulation Tool for Blockchain Systems,” *Frontiers in Blockchain* 3:28, 2020, DOI 10.3389/fbloc.2020.00028。§3.2、§4.3–4.4、§5.1、§6.2 Table 4。 | [査読本文](https://www.frontiersin.org/journals/blockchain/articles/10.3389/fbloc.2020.00028/full), [BlockSim固定コミット](https://github.com/maher243/BlockSim/tree/603361dab49101cdd820dbfd86e19536d841cbae) |
| BCX | P. Barucca, C. Campajola, J. Xu, “How the interplay between power concentration, competition, and propagation affects the resource efficiency of distributed ledgers,” *PNAS Nexus* 5(5):pgag135, 2026, DOI 10.1093/pnasnexus/pgag135。Results Eq. (1)–(8)、Figs. 3–5、Methods、Data Availability。 | [DOI](https://doi.org/10.1093/pnasnexus/pgag135), [査読版のPMC本文](https://pmc.ncbi.nlm.nih.gov/articles/PMC13203942/), [比較用arXiv v1](https://arxiv.org/pdf/2411.10249v1), [著者のデータ処理リポジトリ](https://github.com/xujiahuayz/fork) |
| BTC | Bitcoin Core v29.0, mainnet 定数 `nPowTargetSpacing=10*60`、ターゲットを超えるハッシュを拒否する PoW 検査。 | [chainparams.cpp L103](https://github.com/bitcoin/bitcoin/blob/v29.0/src/kernel/chainparams.cpp#L103), [pow.cpp](https://github.com/bitcoin/bitcoin/blob/v29.0/src/pow.cpp), [ヘッダ仕様](https://developer.bitcoin.org/reference/block_chain.html#block-headers) |
| MIT | MIT OpenCourseWare, *RES.6-012 Introduction to Probability*, Spring 2018。講義1–3（条件付き・独立）、4–8（離散・連続・期待値）、21–22（ベルヌーイ・ポアソン過程）、19–20（標本平均・近似）。 | [講義](https://ocw.mit.edu/courses/res-6-012-introduction-to-probability-spring-2018/resources/lecture-videos/), [講義22資料](https://ocw.mit.edu/courses/res-6-012-introduction-to-probability-spring-2018/1f25a3930276f573b7be8cce5243f885_MITRES_6_012S18_L22AS.pdf) |
| W | E. B. Wilson, “Probable Inference, the Law of Succession, and Statistical Inference,” *JASA* 22(158):209–212, 1927。スコア不等式の反転。NIST標準手順で式を照合。 | [原論文](https://doi.org/10.1080/01621459.1927.10502953), [NIST Wilson式](https://www.itl.nist.gov/div898/software/dataplot/refman1/auxillar/propconf.htm) |
| G | NIST/SEMATECH, *e-Handbook of Statistical Methods*, §1.3.6.6.11 Gamma Distribution。形状・尺度の表記と積分。 | [ガンマ分布](https://www.itl.nist.gov/div898/handbook/eda/section3/eda366b.htm) |
| PY | Python 3.13 Standard Library, `random`。 `Random`, `expovariate`, `gammavariate`, `choices`、シード再現性。 | [Python公式](https://docs.python.org/3.13/library/random.html) |
| FD | ISSEI51, *Flow Design*, commit 57cf779ec63dcfb493e605d61c379002e2bf0ddd。視覚上の識別、軸単位、色の役割、背景。 | [Chart設計](https://github.com/ISSEI51/flow-design/blob/57cf779ec63dcfb493e605d61c379002e2bf0ddd/docs/web/components/chart.md), [トークン](https://github.com/ISSEI51/flow-design/blob/57cf779ec63dcfb493e605d61c379002e2bf0ddd/docs/web/tokens.md) |

## 先行研究の読み解き

### Yellow Paper

ブロックヘッダは正しい mix digest とターゲット以下の出力、さらに仕様の算出した難易度を満たす。Berlin版の仕様は旧EthereumのPoWを扱う。Bitcoin Coreは double SHA-256のターゲット判定を行う。両者の共通点は試行の成功をしきい値で判定できること。具体的なハッシュ関数、データ形式、難易度の更新はそれぞれの実装に依存する。確率の導出は [数理モデル §1](mathematical-model.md#1-pow-から採掘率へ)。

### Decker & Wattenhofer

計測ノードが多数のBitcoinピアに接続し、自らは情報を中継せず、ブロック情報の `inv` の到着差を記録（§III-B、Fig. 3、pp.4–5）。遅延の基準は計測ノードへの最初の通知。中央値6.5秒・平均12.6秒で、40秒後も約5%が未受信。当時の通知は受信・検証を終えた時刻の代理指標。高さ180,000〜190,000の測定について§IV-Aは169件、1.69%と報告。接続できないノードの分岐は見逃し得る。§IV-B Eq. (1)–(2)は未受信ノードの割合を採掘能力の割合として用いるため、発見力がノード間で一様という仮定を明示。§IV-C Eq. (3)は633.68秒と未受信面積11.37秒で1.78%を予測し、一様性の仮定を差の候補として挙げる。§III-Bの12.6秒から11.37秒への変換手順は本文から確定できなかった。

**データの取得範囲**。論文PDF、ETH Zürich書誌、著者の文献アーカイブ、著者の2013年メーリングリスト告知を調査した。告知は2013-11-23の別の観測ページを指す。対象期間・対象ブロックに対応する受信通知の生ログを公開資料から取得できなかった。実験8は記載パラメータの再計算と合成条件であり、Fig. 3の読取り値も使用していない。[ETH書誌](https://hdl.handle.net/20.500.11850/74095), [著者の文献アーカイブ](https://cdecker.github.io/btcresearch/2013/decker2013propagation.html), [著者による2013年の告知](https://www.mail-archive.com/search?f=1&l=bitcoin-development%40lists.sourceforge.net&o=newest&q=date%3A20131124)

### BlockSim

§5.1はベルヌーイ試行をポアソン過程で近似し、採掘待ち時間を指数分布で生成する。ハッシュパワー0のノードを扱える。§3.2と§4.3は伝播を遅延として扱い、参照コードは平均Bdelayの指数乱数で受信イベントを作る。§6.2 Table 4は T=600秒、Bdelay=12.6秒で stale rate 1.73±0.09% を報告する（10,000ブロックを10回）。同節本文のDW観測値は1.69%だがTable 4の値は1.68%。本研究はDW原典の1.69%を採用。BlockSimは採掘・受信・チェーン選択を時系列上で処理し、stale率の分母は総生成ブロック数。本研究は独立して初期化した1伝播窓を分母とする。コードに関する照合は [実装根拠](code-provenance.md)。

### Barucca・Campajola・Xu

査読版は Introduction でDWの均等仮定と観測値を論じ、Resultsの Eq. (6) で能力の異なるマイナーに対する共通伝播窓の分岐確率、Eq. (7)–(8)で短い窓のHHI近似を導く。Methodsでは実測分岐・採掘シェア・伝播分位点を収集し、Figs. 3–5で適合条件や含意を調べ、Eq. (14)とFig. 7で採掘資源の損失にも及ぶ。arXiv:2411.10249v1（2024-11-15公開）の Eq. (6)–(8) の基本形は同じ。arXiv v1 §C.4 は20,000ブロック窓を用い、歴史的推移をFig. 4に示す。査読版 Methods の採掘率推定は2,016ブロック窓で、対応する歴史的比較はFig. 3。査読版Fig. 7は2025-01-01時点の入力を記載する。査読版Discussionは、発見者によらない単一のΔ₀を仮定したことを限界に挙げる。本文での図番号・実証への言及は査読版に基づく。論文中の指数・対数正規・切断べき分布の比較は採掘率の分布に関するもの。今回のガンマ分布の対象は遅延倍率。共通遅延条件でEq. (6)を照合した上で、受信先への割り当て、発信元別行列、確率的な遅延を制御することが本研究の数値実験の位置づけ。著者のデータ処理コードは所在確認のみで、本実装の参照には使っていない。
