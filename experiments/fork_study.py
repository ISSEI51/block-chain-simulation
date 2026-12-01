"""事前計画に基づく実験4〜8を実行し、CSV・JSONと実行情報を保存する。"""

import argparse
import hashlib
import json
import math
import platform
import random
import statistics
import sys
import time
import tomllib
from dataclasses import asdict, dataclass, replace
from datetime import datetime
from importlib.metadata import PackageNotFoundError, version
from pathlib import Path
from typing import Any

from fork_probability import fork_probability_discrete, wilson_interval, write_csv

from blockchain.fork_model import ForkWindow, fork_probability
from blockchain.fork_monte_carlo import simulate

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_CONFIG = ROOT / "experiments" / "fork_study.toml"
DEFAULT_RESULTS = ROOT / "data" / "results" / "fork-study"


@dataclass(frozen=True)
class Condition:
    key: str
    experiment: int
    series: str
    x: float
    window: ForkWindow
    uniform: ForkWindow


def conditions(config: dict[str, Any]) -> list[Condition]:
    """設定から比較条件を展開する。数式と乱数生成は別モジュールで扱う。"""
    result: list[Condition] = []

    def add(experiment: int, series: str, x: float, window: ForkWindow) -> None:
        coordinate = float(window.interval_s if experiment == 7 else x)
        key = f"{experiment}/{series}/{coordinate:g}"
        uniform = replace(window, shares=(1 / len(window.shares),) * len(window.shares))
        result.append(Condition(key, experiment, series, x, window, uniform))

    fixed = config["fixed_finder"]
    interval = fixed["interval_s"]
    shares = tuple(fixed["shares"])
    fast = ForkWindow(interval, shares, (tuple(fixed["fast_s"]),), finder=0)
    slow = replace(fast, delay_rows_s=(tuple(fixed["slow_s"]),))
    for label, window in (("Fast B", fast), ("Slow B", slow)):
        for q in fixed["concentration"]:
            rest = (1 - q) / (len(shares) - 1)
            add(4, label, q, replace(window, shares=(rest, q, *([rest] * (len(shares) - 2)))))

    variance = config["variance"]
    variable = replace(slow, interval_s=variance["interval_s"])
    for cv in variance["cv"]:
        if cv == 0:
            add(5, "Fixed", cv, variable)
        else:
            add(5, "Independent", cv, replace(variable, cv=cv))
            add(5, "Shared", cv, replace(variable, cv=cv, shared_delay=True))

    finders = config["finders"]
    shares = tuple(finders["shares"])
    directed = tuple(tuple(row) for row in finders["directed_s"])
    common = tuple(
        tuple(0.0 if i == j else finders["common_s"] for j in range(len(shares)))
        for i in range(len(shares))
    )
    for label, matrix in (("Directed", directed), ("Common", common)):
        window = ForkWindow(interval, shares, matrix)
        for k, (weight, row) in enumerate(window.conditional_rows()):
            if weight > 0:
                add(6, label, k, replace(window, finder=k, delay_rows_s=(row,)))
        add(6, label, len(shares), window)

    for label, window in (("Fast B", fast), ("Slow B", slow)):
        for value in config["intervals"]["values_s"]:
            mean = statistics.fmean(window.delay_rows_s[0])
            varied = replace(window, interval_s=value)
            add(7, label, mean / varied.interval_s, varied)

    decker = config["decker"]
    observed, blocks = decker["observed_forks"], decker["observed_blocks"]
    if (
        type(observed) is not int
        or type(blocks) is not int
        or not 0 <= observed <= blocks
        or not blocks
    ):
        raise ValueError("観測ブロック数を正整数、分岐件数を0〜観測ブロック数で指定してください")
    if not 0 <= decker["reported_prediction"] <= 1:
        raise ValueError("先行研究の予測値は0〜1が必要です")
    if not math.isfinite(decker["reported_mean_s"]) or decker["reported_mean_s"] < 0:
        raise ValueError("先行研究の平均遅延は非負の有限値が必要です")
    if decker["interval_s"] < 1:
        raise ValueError("Deckerの1秒窓の離散式には1秒以上の間隔が必要です")
    n = decker["synthetic_miners"]
    if type(n) is not int or n < 2:
        raise ValueError("Decker合成条件は2人以上が必要です")
    area = decker["area_s"]
    uniform = (1 / n,) * n
    delays = (0.0,) + (area * n / (n - 1),) * (n - 1)
    add(8, "Synthetic", area, ForkWindow(decker["interval_s"], uniform, (delays,), finder=0))
    if len({condition.key for condition in result}) != len(result):
        raise ValueError("実験条件が重複しています")
    return result


def statistics_row(forks: int, trials: int, theory: float) -> dict[str, Any]:
    """二項推定値、Wilson区間、理論を基準にしたスコア残差をまとめる。"""
    observed = forks / trials
    lo, hi = wilson_interval(forks, trials)
    theory_se = math.sqrt(theory * (1 - theory) / trials)
    return {
        "forks": forks,
        "trials": trials,
        "estimate": observed,
        "theory": theory,
        "difference": observed - theory,
        "standard_error": math.sqrt(observed * (1 - observed) / trials),
        "ci95_low": 0.0 if forks == 0 else lo,
        "ci95_high": 1.0 if forks == trials else hi,
        "score_z": (observed - theory) / theory_se if theory_se > 0 else None,
    }


def family_check(rows: list[dict[str, Any]], alpha: float) -> dict[str, Any]:
    """全追加条件のスコア検定にBonferroni補正を適用する。"""
    if not 0 < alpha < 1:
        raise ValueError("有意水準は0と1の間で指定してください")
    cutoff = statistics.NormalDist().inv_cdf(1 - alpha / (2 * len(rows)))
    flagged, rare = [], []
    for row in rows:
        p, n, z = row["theory"], row["trials"], row["score_z"]
        if p in (0, 1):
            if row["estimate"] != p:
                flagged.append(row["key"])
        elif n * min(p, 1 - p) < 20:
            rare.append(row["key"])
        elif abs(z) > cutoff:
            flagged.append(row["key"])
    return {
        "alpha": alpha,
        "conditions": len(rows),
        "bonferroni_score_cutoff": cutoff,
        "flagged": flagged,
        "score_normal_approximation_skipped": rare,
        "pointwise_95ci_contains_theory": sum(
            row["ci95_low"] <= row["theory"] <= row["ci95_high"] for row in rows
        ),
    }


def run(config_path: Path, output: Path) -> None:
    """条件別・乱数列別の結果と再実行に必要なメタデータを保存する。"""
    start = time.perf_counter()
    config_bytes = config_path.read_bytes()
    config = tomllib.loads(config_bytes.decode())
    specs = conditions(config)
    sim = config["simulation"]
    seeds = sim["replicates"]
    if not seeds or any(type(seed) is not int for seed in seeds) or len(set(seeds)) != len(seeds):
        raise ValueError("相異なる整数の基準シードを1つ以上指定してください")
    trials = sim["trials_per_replicate"]
    checkpoints = (*sim["checkpoints"], trials)
    if not 0 < sim["alpha"] < 1:
        raise ValueError("有意水準は0と1の間で指定してください")
    streams = [random.Random(seed) for seed in seeds]
    used_seeds: set[int] = set()
    pooled: list[dict[str, Any]] = []
    replicas: list[dict[str, Any]] = []
    precision: list[dict[str, Any]] = []

    for condition in specs:
        window = condition.window
        theory = fork_probability(window)
        fixed_mean = fork_probability(replace(window, cv=0.0))
        labels = {
            "key": condition.key,
            "experiment": condition.experiment,
            "series": condition.series,
            "x": condition.x,
            "interval_s": window.interval_s,
            "finder": "mixed" if window.finder is None else window.finder,
        }
        total = 0
        for root_seed, stream in zip(seeds, streams, strict=True):
            seed = stream.getrandbits(63)
            while seed in used_seeds:
                seed = stream.getrandbits(63)
            used_seeds.add(seed)
            counts = simulate(window, checkpoints, seed)
            total += counts[trials]
            seed_labels = {**labels, "root_seed": root_seed, "seed": seed}
            replicas.append({**seed_labels, **statistics_row(counts[trials], trials, theory)})
            if (
                condition.experiment == 6
                and window.finder is None
                and condition.series == "Directed"
            ):
                precision.extend(
                    {**seed_labels, **statistics_row(count, n, theory)}
                    for n, count in counts.items()
                )
        row = {
            **labels,
            **statistics_row(total, trials * len(seeds), theory),
            "uniform_theory": fork_probability(condition.uniform),
            "fixed_mean_theory": fixed_mean,
        }
        pooled.append(row)
        print(
            f"{condition.key:24s} {total:6d}/{row['trials']}   MC {row['estimate']:.6%}"
            f"   theory {theory:.6%}",
            flush=True,
        )

    assessment = family_check(pooled, sim["alpha"])
    decker = config["decker"]
    comparison = {
        **decker,
        "observed_probability": decker["observed_forks"] / decker["observed_blocks"],
        "equation_3": fork_probability_discrete(decker["area_s"], decker["interval_s"]),
        "continuous": pooled[-1]["theory"],
        "mean_12_6_substitution": fork_probability_discrete(
            decker["reported_mean_s"], decker["interval_s"]
        ),
    }

    environment = {"python": sys.version.split()[0], "platform": platform.platform()}
    for package in ("matplotlib", "pytest", "ruff", "mypy"):
        try:
            environment[package] = version(package)
        except PackageNotFoundError:
            environment[package] = "not installed"
    metadata = {
        "created_at": datetime.now().astimezone().isoformat(timespec="seconds"),
        "wall_seconds": time.perf_counter() - start,
        "environment": environment,
        "config_sha256": hashlib.sha256(config_bytes).hexdigest(),
        "config": config,
        "conditions": [asdict(spec) for spec in specs],
        "assessment": assessment,
        "decker": comparison,
    }
    write_csv(output / "conditions.csv", pooled, lineterminator="\n")
    write_csv(output / "replicates.csv", replicas, lineterminator="\n")
    if precision:
        write_csv(output / "precision.csv", precision, lineterminator="\n")
    (output / "metadata.json").write_text(
        json.dumps(metadata, indent=2, ensure_ascii=False, allow_nan=False) + "\n", encoding="utf-8"
    )
    print(json.dumps(assessment, ensure_ascii=False))
    print(json.dumps(comparison, ensure_ascii=False))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", type=Path, default=DEFAULT_CONFIG)
    parser.add_argument("--out-dir", type=Path, default=DEFAULT_RESULTS)
    args = parser.parse_args()
    run(args.config, args.out_dir)


if __name__ == "__main__":
    main()
