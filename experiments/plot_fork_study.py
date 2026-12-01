"""追加実験CSVから論文用のPNG（300 dpi）とベクトルPDFを生成する。"""

import argparse
import csv
from pathlib import Path

import matplotlib
from fork_probability import EXPERIMENT, GRID, INK, UNIFORM, WEIGHTED
from fork_study import DEFAULT_RESULTS, ROOT

matplotlib.use("Agg")

from matplotlib import pyplot as plt  # noqa: E402
from matplotlib.axes import Axes  # noqa: E402

DEFAULT_FIGURES = ROOT / "docs" / "figures" / "fork-study"
Row = dict[str, str]


def measure(rows: list[Row], key: str, scale: float = 1.0) -> list[float]:
    return [float(row[key]) * scale for row in rows]


def compare(
    ax: Axes, rows: list[Row], x: list[float], uniform: bool = False, baseline: bool = False
) -> None:
    """理論曲線、モンテカルロの点、各点の95% Wilson区間を描く。"""
    if uniform:
        ax.plot(x, measure(rows, "uniform_theory", 100), "--", color=UNIFORM, label="Equal shares")
    if baseline:
        ax.plot(
            x, measure(rows, "fixed_mean_theory", 100), "--", color=UNIFORM, label="Fixed means"
        )
    ax.plot(x, measure(rows, "theory", 100), color=WEIGHTED, label="Theory", linewidth=1.6)
    point = measure(rows, "estimate", 100)
    low, high = (measure(rows, key, 100) for key in ("ci95_low", "ci95_high"))
    ax.errorbar(
        x,
        point,
        yerr=[
            [p - limit for p, limit in zip(point, low, strict=True)],
            [limit - p for p, limit in zip(point, high, strict=True)],
        ],
        fmt="o",
        ms=4,
        color=EXPERIMENT,
        capsize=2,
        lw=1,
        label="Monte Carlo (95% Wilson CI)",
    )
    ax.grid(axis="y", color=GRID)
    ax.set_axisbelow(True)


def generate(results: Path, output: Path) -> None:
    """既存の研究用色を引き継ぎ、線種と点でも系列を区別する。"""
    with (results / "conditions.csv").open(newline="", encoding="utf-8") as source:
        rows = list(csv.DictReader(source))
    output.mkdir(parents=True, exist_ok=True)
    plt.rcParams.update(
        {
            "font.size": 10,
            "pdf.fonttype": 42,
            "text.color": INK,
            "axes.labelcolor": INK,
            "axes.spines.top": False,
            "axes.spines.right": False,
            "legend.frameon": False,
        }
    )
    n_min, n_max = min(measure(rows, "trials")), max(measure(rows, "trials"))
    sample = f"n = {n_min:,.0f}" if n_min == n_max else f"n = {n_min:,.0f}–{n_max:,.0f}"

    def save(name: str) -> None:
        fig.savefig(output / f"{name}.png", dpi=300)
        fig.savefig(output / f"{name}.pdf")
        plt.close(fig)

    plots = [
        (4, "concentration", ("Fast B", "Slow B"), "Hash share of B [%]", 100),
        (5, "delay_variability", ("Independent", "Shared"), "Delay coefficient of variation", 1),
        (6, "first_finder", ("Directed", "Common"), "First finder", 1),
        (7, "block_interval", ("Fast B", "Slow B"), "Mean delay / block interval", 1),
    ]
    for experiment, name, series, xlabel, scale in plots:
        fig, axes = plt.subplots(1, 2, figsize=(8.3, 3.5), layout="constrained", sharey=True)
        for ax, label in zip(axes, series, strict=True):
            subset = [
                row
                for row in rows
                if row["experiment"] == str(experiment)
                and (row["series"] == label or (experiment == 5 and row["series"] == "Fixed"))
            ]
            subset.sort(key=lambda row: float(row["x"]))
            x = measure(subset, "x", scale)
            panel_xlabel = xlabel
            if experiment == 7:
                if any(x):
                    ax.set_xscale("log")
                else:
                    subset.sort(key=lambda row: float(row["interval_s"]))
                    x = measure(subset, "interval_s")
                    panel_xlabel = "Block interval [s]"
            if experiment == 6:
                # 発見者別の点と混合の点の間に、連続量としての意味を持たせない。
                ticks = [
                    "Mixed" if row["finder"] == "mixed" else chr(65 + int(row["finder"]))
                    for row in subset
                ]
                compare(ax, subset, x, uniform=True)
                for line in ax.lines[:2]:
                    line.set_linestyle("none")
                    line.set_marker("_")
                    line.set_markersize(13)
                ax.set_xticks(x, ticks)
            else:
                compare(ax, subset, x, uniform=experiment in (4, 7), baseline=experiment == 5)
            ax.set_title(label)
            ax.set_xlabel(panel_xlabel)
        if experiment != 5:
            # 両パネルのデータを描いてから共有範囲の下限を固定する。
            axes[0].set_ylim(bottom=0)
        axes[0].set_ylabel("Fork probability [%]")
        axes[1].legend(fontsize=8)
        interval = float(subset[0]["interval_s"])
        suffix = "" if experiment == 7 else f"; T = {interval:g} s"
        fig.suptitle(f"Experiment {experiment} · {sample} per condition{suffix}", fontsize=11)
        save(name)

    fig, ax = plt.subplots(figsize=(8.6, 3.5), layout="constrained")
    x = list(range(1, len(rows) + 1))
    delta = measure(rows, "difference", 100)
    error = [
        measure(rows, "estimate", 100),
        measure(rows, "ci95_low", 100),
        measure(rows, "ci95_high", 100),
    ]
    point, low, high = error
    ax.errorbar(
        x,
        delta,
        yerr=[
            [p - limit for p, limit in zip(point, low, strict=True)],
            [limit - p for p, limit in zip(point, high, strict=True)],
        ],
        fmt="o",
        ms=3.5,
        color=EXPERIMENT,
        capsize=2,
        lw=1,
        label="Monte Carlo − theory (95% Wilson CI)",
    )
    ax.axhline(0, color=UNIFORM, linestyle="--", linewidth=1)
    for i in range(1, len(rows)):
        if rows[i - 1]["experiment"] != rows[i]["experiment"]:
            ax.axvline(i + 0.5, color=GRID)
    ax.set(
        title=f"Experiments 4–8 · {sample} per condition",
        xlabel="Condition index (CSV row order)",
        ylabel="Difference [percentage points]",
    )
    ax.legend(fontsize=8)
    save("residuals")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--results-dir", type=Path, default=DEFAULT_RESULTS)
    parser.add_argument("--fig-dir", type=Path, default=DEFAULT_FIGURES)
    args = parser.parse_args()
    generate(args.results_dir, args.fig_dir)


if __name__ == "__main__":
    main()
