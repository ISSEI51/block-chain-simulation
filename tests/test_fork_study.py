"""独立した手計算、境界条件、乱数標本で分岐実装を検証する。"""

import math
from dataclasses import replace

import pytest

from blockchain.fork_model import ForkWindow, fork_probability
from blockchain.fork_monte_carlo import simulate

DIRECTED = ForkWindow(10, (0.6, 0.3, 0.1), ((0, 2, 4), (1, 0, 3), (3, 1, 0)))


def test_fixed_and_mixed_finders_follow_total_probability() -> None:
    conditional = [1 - math.exp(-a / 10) for a in (1.0, 0.9, 2.1)]
    assert fork_probability(DIRECTED) == pytest.approx(
        0.6 * conditional[0] + 0.3 * conditional[1] + 0.1 * conditional[2]
    )
    for k, row in enumerate(DIRECTED.delay_rows_s):
        fixed = replace(DIRECTED, finder=k, delay_rows_s=(row,))
        assert fork_probability(fixed) == pytest.approx(conditional[k])


def test_equal_reduction_and_small_probability() -> None:
    window = ForkWindow(600, (0.25,) * 4, ((0, 1, 5, 10),), finder=0)
    assert fork_probability(window) == pytest.approx(1 - math.exp(-4 / 600))
    assert fork_probability(replace(window, interval_s=1e100)) == pytest.approx(4e-100, abs=0)


def test_gamma_laplace_matches_independent_exponential_integration() -> None:
    window = ForkWindow(10, (0.5, 0.3, 0.2), ((0, 2, 5),), finder=0, cv=1)
    # CV=1: Exp(1/mean)の受信時計とExp(w/T)の採掘時計を競争させる。
    no_fork = ((1 / 2) / (1 / 2 + 0.03)) * ((1 / 5) / (1 / 5 + 0.02))
    assert fork_probability(window) == pytest.approx(1 - no_fork)
    assert fork_probability(replace(window, shared_delay=True)) == pytest.approx(0.16 / 1.16)
    assert fork_probability(replace(window, cv=0)) > fork_probability(window)


def test_zero_delays_and_only_one_active_miner() -> None:
    zero = replace(DIRECTED, delay_rows_s=((0, 0, 0),) * 3)
    concentrated = replace(DIRECTED, shares=(0, 1, 0), cv=1, shared_delay=True)
    for window in (zero, concentrated):
        assert fork_probability(window) == 0
        assert simulate(window, (100, 200), 5) == {100: 0, 200: 0}


@pytest.mark.parametrize(
    "changes",
    [
        {"interval_s": 0},
        {"interval_s": float("inf")},
        {"shares": (0.6, 0.3, 0.2)},
        {"shares": (0.7, -0.1, 0.4)},
        {"shares": (0.6, float("nan"), 0.4)},
        {"delay_rows_s": ((1, 2, 3), (1, 0, 3), (3, 2, 0))},
        {"delay_rows_s": ((0, -2, 3), (1, 0, 3), (3, 2, 0))},
        {"delay_rows_s": ((0, 2, 3),)},
        {"finder": 3},
        {"shares": (0, 0.3, 0.7), "finder": 0, "delay_rows_s": ((0, 2, 3),)},
        {"cv": -1},
    ],
)
def test_invalid_windows(changes: dict[str, object]) -> None:
    with pytest.raises(ValueError):
        replace(DIRECTED, **changes)  # type: ignore[arg-type]


@pytest.mark.parametrize("checkpoints", [(), (0,), (10, 5), (5, 5)])
def test_invalid_checkpoints(checkpoints: tuple[int, ...]) -> None:
    with pytest.raises(ValueError):
        simulate(DIRECTED, checkpoints, 42)


@pytest.mark.parametrize("seed", [42, 71])
@pytest.mark.parametrize(
    "window",
    [
        DIRECTED,
        replace(DIRECTED, finder=2, delay_rows_s=(DIRECTED.delay_rows_s[2],), cv=0.5),
        replace(DIRECTED, cv=1, shared_delay=True),
    ],
)
def test_simulation_repeatable_and_within_conservative_sampling_error(
    window: ForkWindow, seed: int
) -> None:
    n = 20_000
    result = simulate(window, (100, n), seed)
    assert result == simulate(window, (100, n), seed)
    assert result[n] == simulate(window, (n,), seed)[n]
    theory = fork_probability(window)
    # Bernsteinの片側尾確率の両側和が 2e^-20 以下になる誤差許容幅。
    tolerance = math.sqrt(40 * theory * (1 - theory) / n) + 40 / (3 * n)
    assert abs(result[n] / n - theory) < tolerance


def test_rounded_shares_keep_saturated_mixture_in_probability_range() -> None:
    window = ForkWindow(1, (0.5, 0.5000000000005), ((0, 10_000), (10_000, 0)))
    assert math.fsum(window.shares) == 1
    assert fork_probability(window) == 1


def test_wilson_endpoints_and_zero_delay_config(monkeypatch: pytest.MonkeyPatch) -> None:
    import tomllib
    from pathlib import Path

    experiments = Path(__file__).resolve().parents[1] / "experiments"
    monkeypatch.syspath_prepend(str(experiments))
    from fork_study import conditions, statistics_row

    assert statistics_row(0, 3, 0)["ci95_low"] == 0
    assert statistics_row(10, 10, 1)["ci95_high"] == 1

    path = experiments / "fork_study.toml"
    config = tomllib.loads(path.read_text())
    fixed = config["fixed_finder"]
    fixed["fast_s"] = fixed["slow_s"] = [0] * len(fixed["shares"])
    intervals = [row for row in conditions(config) if row.experiment == 7]
    assert len(intervals) == 2 * len(config["intervals"]["values_s"])
    assert all(row.x == fork_probability(row.window) == 0 for row in intervals)

    config["decker"]["observed_forks"] = -169
    with pytest.raises(ValueError, match="観測ブロック数"):
        conditions(config)
