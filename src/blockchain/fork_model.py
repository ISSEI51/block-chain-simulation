"""同じ親を持つ競合ブロックが最初に生まれる確率の理論計算。"""

import math
from dataclasses import dataclass


@dataclass(frozen=True)
class ForkWindow:
    """T秒、占有率w、発見者から各受信先への平均遅延をまとめる。"""

    interval_s: float
    shares: tuple[float, ...]
    delay_rows_s: tuple[tuple[float, ...], ...]
    finder: int | None = None
    cv: float = 0.0
    shared_delay: bool = False

    def __post_init__(self) -> None:
        n = len(self.shares)
        if not math.isfinite(self.interval_s) or self.interval_s <= 0:
            raise ValueError("平均生成間隔は正の有限値が必要です")
        if not self.shares or any(not 0 <= w <= 1 for w in self.shares):
            raise ValueError("占有率は0〜1の有限値が必要です")
        total = math.fsum(self.shares)
        if not math.isclose(total, 1.0, rel_tol=0, abs_tol=1e-12):
            raise ValueError("占有率の合計は1が必要です")
        if total != 1.0:
            # 許容した浮動小数の丸め誤差は、理論と抽選の両方で補正する。
            object.__setattr__(self, "shares", tuple(w / total for w in self.shares))
        if self.finder is not None and (
            type(self.finder) is not int
            or not 0 <= self.finder < n
            or self.shares[self.finder] == 0
        ):
            raise ValueError("固定発見者には正の占有率が必要です")
        expected_rows = n if self.finder is None else 1
        if len(self.delay_rows_s) != expected_rows:
            raise ValueError("発見者ごとに遅延行を1つ指定してください")
        finders = range(n) if self.finder is None else (self.finder,)
        for finder, row in zip(finders, self.delay_rows_s, strict=True):
            if len(row) != n or any(not math.isfinite(t) or t < 0 for t in row):
                raise ValueError("各受信先の遅延には非負の有限値が必要です")
            if row[finder] != 0:
                raise ValueError("発見者自身の遅延は0が必要です")
        if not math.isfinite(self.cv) or not 0 <= self.cv <= 10:
            raise ValueError("変動係数は0〜10が必要です")
        if self.cv > 0 and self.cv < 1e-6:
            raise ValueError("乱数生成のため正の変動係数は1e-6以上が必要です")

    def conditional_rows(self) -> tuple[tuple[float, tuple[float, ...]], ...]:
        """発見者の生起確率とその受信時刻ベクトルを返す。"""
        if self.finder is not None:
            return ((1.0, self.delay_rows_s[0]),)
        return tuple(zip(self.shares, self.delay_rows_s, strict=True))


def conditional_probability(window: ForkWindow, mean_delays_s: tuple[float, ...]) -> float:
    """固定遅延またはガンマ倍率のラプラス変換から条件付き確率を求める。"""
    exposure = [
        (w * t) / window.interval_s for w, t in zip(window.shares, mean_delays_s, strict=True)
    ]
    variance = window.cv**2
    if variance == 0:
        log_survival = -math.fsum(exposure)
    elif window.shared_delay:
        log_survival = -math.log1p(variance * math.fsum(exposure)) / variance
    else:
        log_survival = -math.fsum(math.log1p(variance * term) / variance for term in exposure)
    return -math.expm1(log_survival)


def fork_probability(window: ForkWindow) -> float:
    """固定発見者なら条件付き確率、抽選する場合は全確率を返す。"""
    probability = math.fsum(
        weight * conditional_probability(window, row)
        for weight, row in window.conditional_rows()
        if weight > 0
    )
    return min(1.0, probability)
