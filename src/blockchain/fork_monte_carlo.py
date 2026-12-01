"""採掘時刻と受信時刻を標本化して分岐の有無を数える。"""

import random
from itertools import accumulate

from .fork_model import ForkWindow


def simulate(window: ForkWindow, checkpoints: tuple[int, ...], seed: int) -> dict[int, int]:
    """n試行時点の累積分岐数を返す。理論分岐確率を乱数生成に使わない。"""
    if (
        not checkpoints
        or any(type(n) is not int or n < 1 for n in checkpoints)
        or tuple(sorted(set(checkpoints))) != checkpoints
    ):
        raise ValueError("集計時点は昇順の相異なる正整数で指定してください")

    rng = random.Random(seed)
    # 発見者の抽選は累積占有率を使う。受信が即時のマイナーと採掘しない
    # マイナーは、競合が起きるための候補から外す。
    rows = window.conditional_rows()
    candidates = [
        [(w, delay) for w, delay in zip(window.shares, row, strict=True) if w > 0 and delay > 0]
        for _, row in rows
    ]
    cumulative = tuple(accumulate(weight for weight, _ in rows))
    stochastic = window.cv > 0
    shape = 1 / window.cv**2 if stochastic else 1.0
    scale = 1 / shape
    counts = {}
    forks = previous = 0
    for checkpoint in checkpoints:
        for _ in range(previous, checkpoint):
            row = 0 if len(rows) == 1 else rng.choices(range(len(rows)), cum_weights=cumulative)[0]
            shared = rng.gammavariate(shape, scale) if stochastic and window.shared_delay else 1.0
            for w, mean_delay in candidates[row]:
                # Exp(1) に T/w 秒を掛けると Exp(w/T) の待ち時間になる。
                mining_time = (rng.expovariate(1.0) / w) * window.interval_s
                multiplier = (
                    rng.gammavariate(shape, scale)
                    if stochastic and not window.shared_delay
                    else shared
                )
                if mining_time < mean_delay * multiplier:
                    forks += 1
                    break  # 最初の競合だけで試行の判定が確定する。
        counts[checkpoint] = forks
        previous = checkpoint
    return counts
