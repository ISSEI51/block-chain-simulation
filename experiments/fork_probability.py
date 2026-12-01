"""実験3: 通信遅延と計算能力の偏りがチェーン分岐（競合ブロックの発生）に与える影響。

マイナー A が最初のブロックを発見した時刻を t = 0 とする。ほかのマイナー i は時刻 t_i に
そのブロックを受信し、受信するまでは古い親ブロックの上で採掘を続ける。受信前に採掘に成功した
マイナーが1人以上いれば、同じ親を持つ競合ブロックが生まれる（分岐が発生する）と判定する。

比較するもの:
  - 均等モデル（Decker & Wattenhofer 2013 の式(2)を、全マイナーの計算能力が等しいとして
    連続時間で書いたもの）  P = 1 - exp(-λ · (1/N) Σ t_i)
  - 重み付きモデル（計算能力の占有率 w_i で重み付けしたもの）  P = 1 - exp(-λ · Σ w_i t_i)
  - モンテカルロ法: 各マイナーの採掘時間を指数分布 Exp(λ w_i) から生成し、受信時刻 t_i と比べる

モンテカルロ法では分岐確率の式を使わない。乱数で生成した採掘時間と受信時刻の比較だけから
分岐の有無を数える。理論値と一致するかは、結果を見て初めて分かる。

扱わないもの: 分岐後のチェーン選択、合意形成、最終的な孤立ブロック率、ネットワーク全体の
長期的な分岐率、発見者を抽選した単一伝播窓の平均。

実行例:
    uv run python experiments/fork_probability.py                  # 既定（各ケース 100 万回）
    uv run python experiments/fork_probability.py --trials 100000  # 回数を減らして速く試す
"""

import argparse
import csv
import itertools
import json
import math
import platform
import random
import statistics
import sys
import time
from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent

BLOCK_INTERVAL = (
    600.0  # 平均ブロック生成間隔 T [s]。Bitcoin の目標値（Decker & Wattenhofer 2013, Sec. II-B）
)
TRIALS = 1_000_000  # 各ケースの試行回数
SEED = 42  # 乱数シード（全ケースで同じ値から乱数列を始める）
Z_95 = 1.959963984540054  # 標準正規分布の 97.5% 点（95% 信頼区間に使う）

# グラフの色（Flow Design のトークン。docs/figures/README は作らず、ここに意味を書く）
EXPERIMENT = "#2563eb"  # chart-1: モンテカルロ法の実験値
WEIGHTED = "#d0620c"  # chart-3: 重み付きモデルの理論値
UNIFORM = "#6e6e6e"  # muted-foreground: 均等モデル（先行研究）の理論値
INK, INK_2, GRID = "#202020", "#6e6e6e", "#e5e5e5"


@dataclass(frozen=True)
class Miner:
    """1人のマイナー。

    share: 計算能力の占有率 w_i = h_i / h（0 以上 1 以下、全員の合計が 1）
    delay: 発見されたブロックを受信する時刻 t_i [s]（発見者は 0）
    """

    name: str
    share: float
    delay: float


@dataclass(frozen=True)
class Case:
    key: str
    label: str
    miners: tuple[Miner, ...]


def make_case(key: str, label: str, shares: Sequence[float], delays: Sequence[float]) -> Case:
    names = "ABCDE"
    miners = tuple(Miner(n, w, t) for n, w, t in zip(names, shares, delays, strict=True))
    return Case(key, label, miners)


# 実験条件（現実の観測値ではなく、変数の影響を比べるために設定した仮想条件）
# 3ケースとも受信時刻の集合は {0, 1, 3, 5, 7}。ケース2と3は計算能力の分布も同じで、
# 「どのマイナーがどの受信時刻か」の対応だけが違う。
CASES: tuple[Case, ...] = (
    make_case("case1", "ケース1: 均等", [0.2, 0.2, 0.2, 0.2, 0.2], [0, 1, 3, 5, 7]),
    make_case("case2", "ケース2: 大きいBが早く受信", [0.2, 0.4, 0.2, 0.1, 0.1], [0, 1, 3, 5, 7]),
    make_case("case3", "ケース3: 大きいBが遅く受信", [0.2, 0.4, 0.2, 0.1, 0.1], [0, 7, 3, 5, 1]),
)


# ---- 入力の検査 ----


def validate_miners(miners: Sequence[Miner]) -> None:
    """マイナーの設定が分岐確率の計算に使える条件を満たすかを確かめる。

    満たさない場合は補正せずに ValueError を出す（黙って正規化すると、設定の誤りに気付けない）。
    """
    if not miners:
        raise ValueError("マイナーが1人もいません")
    names = [m.name for m in miners]
    if len(set(names)) != len(names):
        raise ValueError(f"マイナーの名前が重複しています: {names}")
    for m in miners:
        if not (math.isfinite(m.share) and 0.0 <= m.share <= 1.0):
            raise ValueError(f"{m.name}: 占有率は 0 以上 1 以下にしてください（{m.share}）")
        if not (math.isfinite(m.delay) and m.delay >= 0.0):
            raise ValueError(f"{m.name}: 受信時刻は 0 以上の有限の値にしてください（{m.delay}）")
    total = math.fsum(m.share for m in miners)
    if not math.isclose(total, 1.0, rel_tol=0.0, abs_tol=1e-9):
        raise ValueError(f"占有率の合計が 1 になりません（合計 {total!r}）")


def validate_interval(block_interval: float) -> None:
    if not (math.isfinite(block_interval) and block_interval > 0):
        raise ValueError(f"平均ブロック生成間隔は正の値にしてください（{block_interval}）")


# ---- 理論モデル ----


def uninformed_area_uniform(miners: Sequence[Miner]) -> float:
    """均等モデルの ∫₀^∞ (1 − f(t)) dt [s]。

    f(t) = (1/N) Σ I_i(t) は「ブロックを受信済みのマイナーの人数の割合」（Decker & Wattenhofer の
    f(t) = E[I(t)]·n⁻¹ に対応。発見者も t = 0 で受信済みとして N に含める）。
    1 − I_i(t) は t < t_i の間だけ 1 なので、∫(1 − I_i) dt = t_i。
    よって積分は受信時刻の単純平均になる。
    """
    validate_miners(miners)
    return statistics.fmean(m.delay for m in miners)


def uninformed_area_weighted(miners: Sequence[Miner]) -> float:
    """重み付きモデルの ∫₀^∞ (1 − f_w(t)) dt = Σ w_i t_i [s]。

    f_w(t) = Σ w_i I_i(t) は「ブロックを受信済みのマイナーが持つ計算能力の割合」。
    Σ w_i = 1 なので 1 − f_w(t) = Σ w_i (1 − I_i(t))、積分すると Σ w_i t_i。
    """
    validate_miners(miners)
    return math.fsum(m.share * m.delay for m in miners)


def fork_probability(area: float, block_interval: float = BLOCK_INTERVAL) -> float:
    """連続時間の表現 P(F ≥ 1) = 1 − exp(−λ · area)、λ = 1/T。

    −expm1(−x) は 1 − e^(−x) と同じ値だが、x が小さいときに桁落ちしない。
    """
    validate_interval(block_interval)
    return -math.expm1(-area / block_interval)


def fork_probability_discrete(area: float, block_interval: float = BLOCK_INTERVAL) -> float:
    """Decker & Wattenhofer の式(2)そのままの離散時間の表現 1 − (1 − P_b)^area。

    P_b は「1秒間にネットワーク全体でブロックが見つかる確率」で、式(1)では P_b ≈ 1/600。
    ここでは P_b = 1/T として、連続時間の表現との差を確かめるためだけに使う。
    """
    validate_interval(block_interval)
    return float(1.0 - (1.0 - 1.0 / block_interval) ** area)


def uninformed_fraction(miners: Sequence[Miner], t: float, weighted: bool) -> float:
    """時刻 t でまだブロックを受信していない割合 1 − f(t)（weighted=True なら 1 − f_w(t)）。"""
    if weighted:
        return math.fsum(m.share for m in miners if t < m.delay)
    return sum(1 for m in miners if t < m.delay) / len(miners)


# ---- モンテカルロ法 ----


@dataclass(frozen=True)
class SimulationResult:
    trials: int
    forks: int  # 競合ブロックが1個以上生まれた試行の数
    conflicts_by_miner: dict[str, int]  # マイナーごとの「受信前に採掘に成功した」回数
    conflict_count_histogram: dict[int, int]  # 受信前に最初の採掘に成功したマイナー数の度数
    seconds: float

    @property
    def probability(self) -> float:
        return self.forks / self.trials


def simulate(
    miners: Sequence[Miner],
    block_interval: float = BLOCK_INTERVAL,
    trials: int = TRIALS,
    seed: int = SEED,
) -> SimulationResult:
    """分岐の有無を、採掘時間の乱数と受信時刻の比較だけから数える。

    1回の試行:
      1. 時刻 0 にマイナー A がブロックを発見する（条件付きの実験）。
      2. 各マイナー i について、同じ親ブロックの上で次に採掘に成功するまでの時間 X_i を
         指数分布 Exp(λ w_i) から独立に生成する。指数分布は無記憶性を持つため、時刻 0 より前に
         どれだけ計算していたかに関係なく、残りの時間は同じ分布に従う。
      3. X_i < t_i（受信より前に成功した）マイナーが1人以上いれば、分岐が発生したと判定する。
         発見者 A は t_A = 0 なので、競合ブロックを作らない。

    計算能力が 0 のマイナーはブロックを発見しないので、乱数を生成しない
    （生成率 0 の指数分布は定義できない。BlockSim も hashPower > 0 のときだけ採掘を予定する）。
    """
    validate_miners(miners)
    validate_interval(block_interval)
    if trials < 1:
        raise ValueError(f"試行回数は 1 以上にしてください（{trials}）")
    rng = random.Random(seed)
    block_rate = 1.0 / block_interval  # λ [1/s]
    # 計算能力が正のマイナーだけを、生成率 λ_i = λ w_i とともに並べる
    active = [(i, block_rate * m.share, m.delay) for i, m in enumerate(miners) if m.share > 0]
    conflicts = [0] * len(miners)
    histogram: Counter[int] = Counter()
    forks = 0
    start = time.perf_counter()
    for _ in range(trials):
        count = 0  # この試行で受信前に採掘したマイナーの数
        for i, rate, delay in active:
            mining_time = rng.expovariate(rate)  # X_i ~ Exp(λ w_i)
            if mining_time < delay:  # 受信する前に採掘に成功した
                count += 1
                conflicts[i] += 1
        histogram[count] += 1
        if count >= 1:
            forks += 1
    elapsed = time.perf_counter() - start
    return SimulationResult(
        trials=trials,
        forks=forks,
        conflicts_by_miner={m.name: conflicts[i] for i, m in enumerate(miners)},
        conflict_count_histogram=dict(sorted(histogram.items())),
        seconds=elapsed,
    )


# ---- 統計 ----


def wilson_interval(successes: int, trials: int, z: float = Z_95) -> tuple[float, float]:
    """二項分布の割合の信頼区間（Wilson のスコア区間）。

    p が 0 に近く、正規近似の区間（p ± z√(p(1−p)/n)）が 0 を下回りうる場合にも使える。
    """
    p = successes / trials
    denom = 1 + z * z / trials
    center = (p + z * z / (2 * trials)) / denom
    half = z * math.sqrt(p * (1 - p) / trials + z * z / (4 * trials * trials)) / denom
    return center - half, center + half


def z_score(observed: float, expected: float, trials: int) -> float:
    """実験値と理論値の差が、理論値のもとでの標準誤差 √(p(1−p)/n) の何倍か。

    理論値が正しければ、z はおよそ標準正規分布に従う（|z| < 1.96 が 95%）。
    """
    if expected <= 0.0:
        return 0.0 if observed == 0.0 else math.inf
    return (observed - expected) / math.sqrt(expected * (1 - expected) / trials)


def summarize_case(case: Case, block_interval: float, trials: int, seed: int) -> dict[str, Any]:
    """1つのケースについて、2つの理論値と実験値、信頼区間、差をまとめる。"""
    miners = case.miners
    area_u = uninformed_area_uniform(miners)
    area_w = uninformed_area_weighted(miners)
    p_u = fork_probability(area_u, block_interval)
    p_w = fork_probability(area_w, block_interval)
    sim = simulate(miners, block_interval, trials, seed)
    p_hat = sim.probability
    low, high = wilson_interval(sim.forks, trials)
    return {
        "case": case.key,
        "label": case.label,
        "shares": {m.name: m.share for m in miners},
        "delays": {m.name: m.delay for m in miners},
        "mean_delay_all": area_u,
        "mean_delay_excluding_finder": statistics.fmean(m.delay for m in miners if m.delay > 0)
        if any(m.delay > 0 for m in miners)
        else 0.0,
        "weighted_delay": area_w,
        "uniform_probability": p_u,
        "uniform_probability_discrete": fork_probability_discrete(area_u, block_interval),
        "weighted_probability": p_w,
        "weighted_probability_discrete": fork_probability_discrete(area_w, block_interval),
        "trials": trials,
        "forks": sim.forks,
        "simulated_probability": p_hat,
        "standard_error": math.sqrt(p_hat * (1 - p_hat) / trials),
        "ci95_low": low,
        "ci95_high": high,
        "diff_vs_uniform": p_hat - p_u,
        "diff_vs_weighted": p_hat - p_w,
        "z_vs_uniform": z_score(p_hat, p_u, trials),
        "z_vs_weighted": z_score(p_hat, p_w, trials),
        "conflicts_by_miner": sim.conflicts_by_miner,
        "conflicts_by_miner_theory": {
            m.name: trials * -math.expm1(-m.share * m.delay / block_interval) for m in miners
        },
        "conflict_count_histogram": sim.conflict_count_histogram,
        "simulation_seconds": sim.seconds,
    }


def derived_seeds(seed: int, n: int) -> list[int]:
    """シード seed から、互いに異なる n 個のシードを決定的に作る。

    同じシードから始めた乱数列（共通乱数）を使うと、ケースどうしの実験値の誤差が相関し、
    複数のケースの結果を「独立な確認」として数えられない。ケースごとに別の乱数列を使うときに使う。
    """
    rng = random.Random(seed)
    return [rng.randrange(2**63) for _ in range(n)]


def assignment_sweep(
    block_interval: float, trials: int, seed: int, independent: bool = False
) -> list[dict[str, Any]]:
    """補助実験: ケース2・3と同じ計算能力（A 20%, B 40%, C 20%, D 10%, E 10%）のまま、
    受信時刻 {1, 3, 5, 7} を B〜E に割り当てる 4! = 24 通りすべてを比べる。

    受信時刻の単純平均（3.2 s）はすべて同じなので、均等モデルの予測は 24 通りとも同じ値になる。
    independent=False: 24 通りとも同じシードから乱数列を始める（共通乱数。誤差が互いに相関する）。
    independent=True: derived_seeds(seed, 24) で割り当てごとに別の乱数列を使う
    （独立な 24 回の試行）。
    """
    shares = [0.2, 0.4, 0.2, 0.1, 0.1]
    perms = list(itertools.permutations([1.0, 3.0, 5.0, 7.0]))
    seeds = derived_seeds(seed, len(perms)) if independent else [seed] * len(perms)
    rows = []
    for perm, run_seed in zip(perms, seeds, strict=True):
        delays = [0.0, *perm]
        case = make_case("sweep", "B,C,D,E=" + ",".join(f"{d:g}" for d in perm), shares, delays)
        s = summarize_case(case, block_interval, trials, run_seed)
        rows.append(
            {
                "seed": run_seed,
                "delay_B": perm[0],
                "delay_C": perm[1],
                "delay_D": perm[2],
                "delay_E": perm[3],
                "weighted_delay": s["weighted_delay"],
                "uniform_probability": s["uniform_probability"],
                "weighted_probability": s["weighted_probability"],
                "trials": trials,
                "forks": s["forks"],
                "simulated_probability": s["simulated_probability"],
                "ci95_low": s["ci95_low"],
                "ci95_high": s["ci95_high"],
                "z_vs_weighted": s["z_vs_weighted"],
                "z_vs_uniform": s["z_vs_uniform"],
            }
        )
    rows.sort(key=lambda r: (r["weighted_delay"], r["delay_B"], r["delay_C"]))
    return rows


# ---- 出力 ----


def display_path(path: Path) -> str:
    """結果ファイルに記録するパス。リポジトリ内なら相対パスにする（個人のディレクトリ名を残さない）。"""
    try:
        return str(path.resolve().relative_to(ROOT))
    except ValueError:
        return str(path)


def write_csv(path: Path, rows: list[dict[str, Any]], *, lineterminator: str = "\r\n") -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0]), lineterminator=lineterminator)
        writer.writeheader()
        writer.writerows(rows)


def case_csv_rows(summary: list[dict[str, Any]]) -> list[dict[str, Any]]:
    keys = [
        "case",
        "label",
        "mean_delay_all",
        "weighted_delay",
        "uniform_probability",
        "weighted_probability",
        "trials",
        "forks",
        "simulated_probability",
        "standard_error",
        "ci95_low",
        "ci95_high",
        "diff_vs_uniform",
        "diff_vs_weighted",
        "z_vs_uniform",
        "z_vs_weighted",
    ]
    return [{k: s[k] for k in keys} for s in summary]


def miner_csv_rows(summary: list[dict[str, Any]]) -> list[dict[str, Any]]:
    rows = []
    for s in summary:
        for name, share in s["shares"].items():
            rows.append(
                {
                    "case": s["case"],
                    "miner": name,
                    "share": share,
                    "delay": s["delays"][name],
                    "weighted_term": share * s["delays"][name],
                    "conflicts_simulated": s["conflicts_by_miner"][name],
                    "conflicts_expected": s["conflicts_by_miner_theory"][name],
                }
            )
    return rows


def markdown_table(summary: list[dict[str, Any]]) -> str:
    lines = [
        "| ケース | Σw_i t_i [s] | 均等モデル | 重み付きモデル | 実験値 | 95% 信頼区間 "
        "| 実験値−重み付き | z（重み付き） | z（均等） |",
        "|---|---:|---:|---:|---:|---:|---:|---:|---:|",
    ]
    for s in summary:
        lines.append(
            f"| {s['label']} | {s['weighted_delay']:.1f} | {s['uniform_probability']:.4%} | "
            f"{s['weighted_probability']:.4%} | {s['simulated_probability']:.4%} | "
            f"{s['ci95_low']:.4%}〜{s['ci95_high']:.4%} | "
            f"{s['diff_vs_weighted'] * 100:+.4f} pt | {s['z_vs_weighted']:+.2f} | "
            f"{s['z_vs_uniform']:+.2f} |"
        )
    return "\n".join(lines)


# ---- グラフ（matplotlib がある場合のみ） ----


def plot_all(
    summary: list[dict[str, Any]], sweep: list[dict[str, Any]], fig_dir: Path
) -> list[Path]:
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib import font_manager

    # 日本語のラベルを使う。使えるフォントがなければ英数字だけのフォントになり、文字が欠ける
    available = {f.name for f in font_manager.fontManager.ttflist}
    jp = [f for f in ("Hiragino Sans", "Noto Sans CJK JP", "IPAexGothic") if f in available]
    plt.rcParams.update(
        {
            "font.family": [*jp, "DejaVu Sans"],
            "font.size": 11,
            "text.color": INK,
            "axes.labelcolor": INK,
            "axes.edgecolor": "#8a8a8a",
            "axes.linewidth": 0.8,
            "axes.grid": True,
            "axes.grid.axis": "y",
            "grid.color": GRID,
            "grid.linewidth": 0.8,
            "xtick.color": INK_2,
            "ytick.color": INK_2,
            "axes.spines.top": False,
            "axes.spines.right": False,
            "legend.frameon": False,
            "savefig.dpi": 200,
            "savefig.bbox": "tight",
            "svg.fonttype": "none",
        }
    )
    fig_dir.mkdir(parents=True, exist_ok=True)
    saved: list[Path] = []

    def save(fig: Any, name: str) -> None:
        for ext in ("png", "pdf"):
            path = fig_dir / f"{name}.{ext}"
            fig.savefig(path)
            saved.append(path)
        plt.close(fig)

    # 図A: 3ケースの比較（均等モデル・重み付きモデル・実験値と95%信頼区間）
    fig, ax = plt.subplots(figsize=(7.2, 4.2))
    xs = list(range(len(summary)))
    width = 0.32
    for x, s in zip(xs, summary, strict=True):
        ax.hlines(
            s["uniform_probability"] * 100,
            x - width,
            x + width,
            colors=UNIFORM,
            linestyles=(0, (4, 3)),
            linewidth=2,
            label="均等モデル（先行研究）" if x == 0 else "_nolegend_",
        )
        ax.hlines(
            s["weighted_probability"] * 100,
            x - width,
            x + width,
            colors=WEIGHTED,
            linewidth=2.5,
            label="重み付きモデル" if x == 0 else "_nolegend_",
        )
        p = s["simulated_probability"] * 100
        ax.errorbar(
            [x],
            [p],
            yerr=[[p - s["ci95_low"] * 100], [s["ci95_high"] * 100 - p]],
            fmt="o",
            color=EXPERIMENT,
            markersize=7,
            markeredgecolor="white",
            markeredgewidth=1.2,
            elinewidth=1.8,
            capsize=5,
            label="実験値（95% 信頼区間）" if x == 0 else None,
            zorder=3,
        )
        ax.annotate(
            f"{p:.3f}%",
            xy=(x + width, p),
            xytext=(6, 0),
            textcoords="offset points",
            va="center",
            fontsize=10,
            color=EXPERIMENT,
        )
    ax.set_xticks(xs, ["ケース1\n均等", "ケース2\nBが早く受信", "ケース3\nBが遅く受信"])
    ax.set_xlim(-0.6, len(summary) - 0.3)
    ax.set_ylim(0, 0.8)
    ax.set_ylabel("分岐確率 P(F ≥ 1) [%]")
    ax.legend(loc="upper left", fontsize=10, ncols=3)
    save(fig, "fork_cases")

    # 図B: 受信時刻の割り当て 24 通り（独立な乱数列）。横軸は Σ w_i t_i
    if sweep:
        fig, ax = plt.subplots(figsize=(7.2, 4.2))
        grid_x = [2.0 + i * 0.025 for i in range(101)]
        block_interval = BLOCK_INTERVAL
        ax.plot(
            grid_x,
            [fork_probability(x, block_interval) * 100 for x in grid_x],
            color=WEIGHTED,
            linewidth=2.5,
            label="重み付きモデル 1 − exp(−λΣw_i t_i)",
        )
        ax.axhline(
            sweep[0]["uniform_probability"] * 100,
            color=UNIFORM,
            linestyle=(0, (4, 3)),
            linewidth=2,
            label="均等モデル（24 通りとも同じ値）",
        )
        sx = [r["weighted_delay"] for r in sweep]
        sy = [r["simulated_probability"] * 100 for r in sweep]
        err = [
            [y - r["ci95_low"] * 100 for y, r in zip(sy, sweep, strict=True)],
            [r["ci95_high"] * 100 - y for y, r in zip(sy, sweep, strict=True)],
        ]
        ax.errorbar(
            sx,
            sy,
            yerr=err,
            fmt="o",
            color=EXPERIMENT,
            markersize=5,
            elinewidth=1.2,
            capsize=2,
            label="実験値（95% 信頼区間。割り当てごとに別の乱数列）",
            zorder=3,
        )
        ax.set_xlim(2.0, 4.5)
        ax.set_ylim(0, 0.8)
        ax.set_xlabel("計算能力で重み付けした受信時刻 Σ w_i t_i [s]")
        ax.set_ylabel("分岐確率 P(F ≥ 1) [%]")
        ax.legend(loc="lower right", fontsize=10)
        save(fig, "fork_assignments")

    # 図C: 未受信の割合 1 − f(t) と 1 − f_w(t)。面積が ∫(1 − f) dt
    fig, axes = plt.subplots(1, 3, figsize=(10.5, 3.4), sharey=True)
    ts = [i * 0.01 for i in range(801)]
    for ax, s, case in zip(axes, summary, CASES, strict=True):
        u = [uninformed_fraction(case.miners, t, weighted=False) for t in ts]
        w = [uninformed_fraction(case.miners, t, weighted=True) for t in ts]
        ax.fill_between(ts, w, step=None, color=WEIGHTED, alpha=0.15, linewidth=0)
        ax.plot(ts, u, color=UNIFORM, linestyle=(0, (4, 3)), linewidth=2, label="1 − f(t)（人数）")
        ax.plot(ts, w, color=WEIGHTED, linewidth=2.5, label="1 − f_w(t)（計算能力）")
        ax.set_title(
            f"{s['label']}\n面積: 人数 {s['mean_delay_all']:.1f} s / 計算能力 "
            f"{s['weighted_delay']:.1f} s",
            fontsize=10.5,
        )
        ax.set_xlabel("ブロック発見からの時間 t [s]")
        ax.set_ylim(0, 1.0)
        ax.set_xlim(0, 8)
    axes[0].set_ylabel("まだ受信していない割合")
    axes[0].legend(loc="upper right", fontsize=9)
    save(fig, "fork_uninformed_share")
    return saved


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None)
    parser.add_argument("--trials", type=int, default=TRIALS, help="各ケースの試行回数")
    parser.add_argument(
        "--sweep-trials",
        type=int,
        default=TRIALS,
        help="補助実験（受信時刻の割り当て 24 通り）の各試行回数。0 で省略",
    )
    parser.add_argument("--seed", type=int, default=SEED)
    parser.add_argument("--block-interval", type=float, default=BLOCK_INTERVAL)
    parser.add_argument("--out-dir", type=Path, default=ROOT / "data" / "results")
    parser.add_argument("--fig-dir", type=Path, default=ROOT / "docs" / "figures")
    parser.add_argument("--no-plot", action="store_true", help="グラフを作らない")
    args = parser.parse_args(argv)

    summary = []
    for case in CASES:
        s = summarize_case(case, args.block_interval, args.trials, args.seed)
        summary.append(s)
        print(
            f"{case.label}: 実験値 {s['simulated_probability']:.4%}"
            f"（重み付き {s['weighted_probability']:.4%}、均等 {s['uniform_probability']:.4%}）"
            f"  {s['simulation_seconds']:.1f} 秒",
            flush=True,
        )

    # 独立な乱数列による再実行: シード 42 から各ケース用のシードを作る（主結果は上の共通シード）
    case_seeds = derived_seeds(args.seed, len(CASES))
    summary_independent = [
        summarize_case(case, args.block_interval, args.trials, case_seed)
        for case, case_seed in zip(CASES, case_seeds, strict=True)
    ]
    for s in summary_independent:
        print(
            f"（独立な乱数列）{s['label']}: 実験値 {s['simulated_probability']:.4%}"
            f"、z（重み付き）{s['z_vs_weighted']:+.2f}"
        )

    sweep, sweep_independent = [], []
    if args.sweep_trials > 0:
        sweep = assignment_sweep(args.block_interval, args.sweep_trials, args.seed)
        sweep_independent = assignment_sweep(
            args.block_interval, args.sweep_trials, args.seed, independent=True
        )
        for name, rows in (("共通の乱数列", sweep), ("独立な乱数列", sweep_independent)):
            worst = max(abs(r["z_vs_weighted"]) for r in rows)
            inside = sum(r["ci95_low"] <= r["weighted_probability"] <= r["ci95_high"] for r in rows)
            print(
                f"補助実験（24 通り、{name}）: 最大 |z| = {worst:.2f}、"
                f"理論値が 95% 信頼区間に入った数 {inside} / 24"
            )

    out = args.out_dir
    write_csv(out / "fork_probability_cases.csv", case_csv_rows(summary))
    write_csv(out / "fork_probability_miners.csv", miner_csv_rows(summary))
    write_csv(out / "fork_probability_cases_independent.csv", case_csv_rows(summary_independent))
    if sweep:
        write_csv(out / "fork_probability_assignments.csv", sweep)
        write_csv(out / "fork_probability_assignments_independent.csv", sweep_independent)
    meta = {
        "generated_at": datetime.now().astimezone().isoformat(timespec="seconds"),
        "python": sys.version.split()[0],
        "platform": platform.platform(),
        "machine": platform.machine(),
        "args": {k: display_path(v) if isinstance(v, Path) else v for k, v in vars(args).items()},
        "conditions": {
            "finder": "A",
            "block_rate_per_second": 1.0 / args.block_interval,
            "random_generator": "random.Random (Mersenne Twister)",
            "streams": (
                "cases / assignments: 全ケースで同じシードから乱数列を開始"
                "（共通乱数。誤差が相関する）。"
                "cases_independent / assignments_independent: derived_seeds(seed) で"
                "ケースごとに別のシードを使う（独立な試行）"
            ),
            "confidence_interval": "Wilson score interval, 95%",
        },
        "cases": summary,
        "cases_independent": summary_independent,
        "assignments": sweep,
        "assignments_independent": sweep_independent,
    }
    out.mkdir(parents=True, exist_ok=True)
    (out / "fork_probability_summary.json").write_text(
        json.dumps(meta, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print("\n" + markdown_table(summary))
    print(f"\n結果を保存しました: {display_path(out)}")

    if not args.no_plot:
        try:
            saved = plot_all(summary, sweep_independent, args.fig_dir)
        except ImportError:
            print("matplotlib がないためグラフは作りません（uv sync --extra plot で導入）")
        else:
            print("グラフを保存しました: " + ", ".join(display_path(p) for p in saved))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
