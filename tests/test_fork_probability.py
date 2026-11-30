"""実験3（experiments/fork_probability.py）の理論モデルとモンテカルロ法を確認する。"""

import csv
import importlib.util
import json
import math
from pathlib import Path
from types import ModuleType

import pytest

ROOT = Path(__file__).resolve().parent.parent


def load() -> ModuleType:
    spec = importlib.util.spec_from_file_location(
        "fork_probability", ROOT / "experiments" / "fork_probability.py"
    )
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


fp = load()


def miners(shares: list[float], delays: list[float]) -> tuple:
    return tuple(fp.Miner(n, w, t) for n, w, t in zip("ABCDEFG", shares, delays, strict=False))


# ---- 実験条件 ----


@pytest.mark.parametrize("case", fp.CASES, ids=lambda c: c.key)
def test_shares_sum_to_one(case):
    """全マイナーの計算能力の合計が 1 であること。"""
    assert math.isclose(math.fsum(m.share for m in case.miners), 1.0, abs_tol=1e-12)
    fp.validate_miners(case.miners)


def test_cases_share_the_same_delay_set_and_mean():
    """3ケースとも受信時刻の集合と単純平均（3.2 s、発見者を除くと 4 s）が同じであること。"""
    for case in fp.CASES:
        delays = sorted(m.delay for m in case.miners)
        assert delays == [0, 1, 3, 5, 7]
        assert fp.uninformed_area_uniform(case.miners) == pytest.approx(3.2)
        assert case.miners[0].name == "A" and case.miners[0].delay == 0
    # ケース2とケース3は計算能力の分布も同じで、対応関係だけが違う
    case2, case3 = fp.CASES[1], fp.CASES[2]
    assert sorted(m.share for m in case2.miners) == sorted(m.share for m in case3.miners)
    assert [m.share for m in case2.miners] == [m.share for m in case3.miners]


def test_invalid_shares_are_rejected():
    with pytest.raises(ValueError, match="合計"):
        fp.validate_miners(miners([0.5, 0.4], [0, 1]))
    with pytest.raises(ValueError, match="占有率"):
        fp.validate_miners(miners([1.5, -0.5], [0, 1]))
    with pytest.raises(ValueError, match="受信時刻"):
        fp.validate_miners(miners([0.5, 0.5], [0, -1]))
    with pytest.raises(ValueError, match="重複"):
        fp.validate_miners((fp.Miner("A", 0.5, 0), fp.Miner("A", 0.5, 1)))
    with pytest.raises(ValueError):
        fp.fork_probability(1.0, block_interval=0)


# ---- 理論モデル ----


def test_known_theoretical_values():
    """手計算の値: Σw_i t_i = 3.2, 2.2, 4.0 [s]、λ = 1/600。"""
    expected_area = [3.2, 2.2, 4.0]
    for case, area in zip(fp.CASES, expected_area, strict=True):
        assert fp.uninformed_area_weighted(case.miners) == pytest.approx(area)
        assert fp.fork_probability(area) == pytest.approx(1 - math.exp(-area / 600))
    assert fp.fork_probability(3.2) == pytest.approx(0.0053191, abs=1e-7)
    assert fp.fork_probability(2.2) == pytest.approx(0.0036600, abs=1e-7)
    assert fp.fork_probability(4.0) == pytest.approx(0.0066445, abs=1e-7)


def test_decker_discrete_and_continuous_forms_are_close():
    """原論文の離散時間の式(2)と連続時間の表現の差は、この条件では相対 0.1% 未満。"""
    for area in (2.2, 3.2, 4.0):
        d = fp.fork_probability_discrete(area)
        c = fp.fork_probability(area)
        assert d > c  # (1 − 1/T)^x < e^(−x/T) なので離散形のほうがわずかに大きい
        assert (d - c) / c < 1e-3
    # 原論文の式(3)の数値: 1 − (1 − 1/633.68)^11.37 ≈ 1.78%
    assert fp.fork_probability_discrete(11.37, 633.68) == pytest.approx(0.0178, abs=5e-5)


def test_equal_shares_make_both_models_identical():
    """計算能力が均等（w_i = 1/N）なら、重み付きモデルは均等モデルに一致する。"""
    for n in (2, 5, 7):
        ms = miners([1 / n] * n, [0, 1.5, 2, 4, 8, 0.3, 9][:n])
        assert fp.uninformed_area_weighted(ms) == pytest.approx(fp.uninformed_area_uniform(ms))
    case1 = fp.CASES[0]
    assert fp.uninformed_area_weighted(case1.miners) == pytest.approx(
        fp.uninformed_area_uniform(case1.miners)
    )


def test_weighted_area_equals_integral_of_uninformed_fraction():
    """Σ w_i t_i が ∫₀^∞ (1 − f_w(t)) dt を数値積分した値と一致すること（式変形の確認）。"""
    for case in fp.CASES:
        dt = 1e-3
        integral = sum(
            fp.uninformed_fraction(case.miners, (k + 0.5) * dt, weighted=True) * dt
            for k in range(int(10 / dt))
        )
        assert integral == pytest.approx(fp.uninformed_area_weighted(case.miners), abs=1e-6)


def test_zero_delay_gives_zero_probability():
    """通信遅延が 0 なら、分岐確率は理論でも実験でも 0。"""
    ms = miners([0.2, 0.4, 0.2, 0.1, 0.1], [0, 0, 0, 0, 0])
    assert fp.fork_probability(fp.uninformed_area_weighted(ms)) == 0.0
    assert fp.fork_probability(fp.uninformed_area_uniform(ms)) == 0.0
    result = fp.simulate(ms, trials=20_000, seed=1)
    assert result.forks == 0


def test_zero_share_miner_is_handled():
    """計算能力 0 のマイナーは競合ブロックを作らない。重み付きモデルの値も変わらない。

    均等モデルは人数で数えるため、計算能力 0 のマイナーを足すだけで値が変わる（モデルの限界）。
    """
    base = miners([0.5, 0.5], [0, 6])
    with_idle = (*base, fp.Miner("C", 0.0, 60.0))
    assert fp.uninformed_area_weighted(with_idle) == pytest.approx(
        fp.uninformed_area_weighted(base)
    )
    assert fp.uninformed_area_uniform(with_idle) != pytest.approx(fp.uninformed_area_uniform(base))
    result = fp.simulate(with_idle, trials=50_000, seed=3)
    assert result.conflicts_by_miner["C"] == 0
    # 計算能力 0 のマイナーには乱数を使わないため、結果はそのマイナーがいない場合と同じになる
    assert result.forks == fp.simulate(base, trials=50_000, seed=3).forks


# ---- モンテカルロ法 ----


def test_same_seed_reproduces_results():
    """同一シードなら同じ結果になること。シードを変えると別の標本になること。"""
    case = fp.CASES[2]
    a = fp.simulate(case.miners, trials=50_000, seed=42)
    b = fp.simulate(case.miners, trials=50_000, seed=42)
    c = fp.simulate(case.miners, trials=50_000, seed=43)
    assert (a.forks, a.conflicts_by_miner) == (b.forks, b.conflicts_by_miner)
    assert a.conflict_count_histogram == b.conflict_count_histogram
    assert (a.forks, a.conflicts_by_miner) != (c.forks, c.conflicts_by_miner)


def test_simulation_counts_are_consistent():
    """F ≥ 1 の試行数と、F の度数分布・マイナーごとの回数が整合すること。"""
    case = fp.CASES[2]
    r = fp.simulate(case.miners, trials=30_000, seed=5)
    hist = r.conflict_count_histogram
    assert sum(hist.values()) == r.trials
    assert r.forks == r.trials - hist.get(0, 0)
    assert sum(k * v for k, v in hist.items()) == sum(r.conflicts_by_miner.values())
    assert r.conflicts_by_miner["A"] == 0  # 発見者は t_A = 0 なので競合ブロックを作らない


@pytest.mark.parametrize("case", fp.CASES, ids=lambda c: c.key)
def test_simulation_agrees_with_weighted_model(case):
    """理論値と実験値の差を統計的に確認する。

    20 万回の試行で、重み付きモデルとの差が理論上の標準誤差の 3 倍以内（|z| < 3）であること。
    閾値は実行前に決めた値で、理論が正しくても失敗する確率は約 0.3%。
    """
    s = fp.summarize_case(case, fp.BLOCK_INTERVAL, 200_000, fp.SEED)
    assert abs(s["z_vs_weighted"]) < 3
    # 95% 信頼区間の半幅は、正規近似の 1.96 × 標準誤差とほぼ同じ（区間の計算の確認）
    half = (s["ci95_high"] - s["ci95_low"]) / 2
    assert half == pytest.approx(fp.Z_95 * s["standard_error"], rel=0.02)


def test_uniform_model_is_rejected_when_power_and_delay_are_correlated():
    """ケース2・3では、実験値は均等モデルから統計的に有意に離れる（|z| > 5）。"""
    for case in fp.CASES[1:]:
        s = fp.summarize_case(case, fp.BLOCK_INTERVAL, 200_000, fp.SEED)
        assert abs(s["z_vs_uniform"]) > 5


def test_derived_seeds_give_independent_streams():
    """共通のシードから作ったケースごとのシードは決定的で、互いに異なる。"""
    seeds = fp.derived_seeds(42, 24)
    assert seeds == fp.derived_seeds(42, 24)
    assert len(set(seeds)) == 24 and 42 not in seeds


def test_assignment_sweep_common_and_independent_streams():
    """補助実験: 24 通りの Σw_i t_i は 9 つの値をとり、均等モデルの値は 24 通りとも同じ。

    共通の乱数列では、同じ占有率・受信時刻のマイナー（C が 3 s など）の結果が割り当てをまたいで
    そろう。独立な乱数列ではそろわない（誤差が相関しない）ことを確かめる。
    """
    common = fp.assignment_sweep(fp.BLOCK_INTERVAL, 3000, 42)
    indep = fp.assignment_sweep(fp.BLOCK_INTERVAL, 3000, 42, independent=True)
    for rows in (common, indep):
        assert len(rows) == 24
        assert len({round(r["weighted_delay"], 9) for r in rows}) == 9
        assert len({r["uniform_probability"] for r in rows}) == 1
    assert len({r["seed"] for r in common}) == 1
    assert len({r["seed"] for r in indep}) == 24
    # 共通の乱数列では、ケース3と同じ割り当て（B=7, C=3, D=5, E=1）の結果は、同じシード・同じ回数で
    # 実行したケース3とまったく同じになる（同じ乱数を使っているため、独立な確認にならない）
    case3 = fp.simulate(fp.CASES[2].miners, fp.BLOCK_INTERVAL, 3000, 42)
    same = [
        r
        for r in common
        if (r["delay_B"], r["delay_C"], r["delay_D"], r["delay_E"]) == (7, 3, 5, 1)
    ]
    assert same[0]["forks"] == case3.forks
    # 独立な乱数列では、同じ割り当てでも別の乱数を使うので、通常は一致しない
    same_indep = [
        r for r in indep if (r["delay_B"], r["delay_C"], r["delay_D"], r["delay_E"]) == (7, 3, 5, 1)
    ]
    assert same_indep[0]["seed"] != 42
    assert same_indep[0]["forks"] != case3.forks


def test_wilson_interval():
    low, high = fp.wilson_interval(50, 10_000)
    assert low < 0.005 < high
    low0, high0 = fp.wilson_interval(0, 100)
    assert low0 == pytest.approx(0.0, abs=1e-12) and 0 < high0 < 0.05


# ---- スクリプト全体 ----


def test_main_small(tmp_path: Path):
    args = ["--trials", "2000", "--sweep-trials", "500", "--no-plot", "--out-dir", str(tmp_path)]
    assert fp.main(args) == 0
    with (tmp_path / "fork_probability_cases.csv").open(encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    assert [r["case"] for r in rows] == ["case1", "case2", "case3"]
    for name in (
        "fork_probability_assignments.csv",
        "fork_probability_assignments_independent.csv",
    ):
        with (tmp_path / name).open(encoding="utf-8") as f:
            assert len(list(csv.DictReader(f))) == 24
    assert (tmp_path / "fork_probability_cases_independent.csv").exists()
    summary = json.loads((tmp_path / "fork_probability_summary.json").read_text(encoding="utf-8"))
    assert summary["args"]["seed"] == 42
    first = [c["forks"] for c in summary["cases"]]
    assert fp.main(args) == 0
    again = json.loads((tmp_path / "fork_probability_summary.json").read_text(encoding="utf-8"))
    assert [c["forks"] for c in again["cases"]] == first
