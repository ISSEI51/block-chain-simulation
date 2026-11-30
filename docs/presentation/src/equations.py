"""スライドに置く数式を、透過 PNG（3 倍の解像度）に書き出す。

PowerPoint の数式エディタの形式（OMML）は pptxgenjs で書けないため、数式は画像にする。
数式を直すときは、このファイルの EQUATIONS を編集して再実行する（編集可能な元データ）。

実行: uv run --extra plot python docs/presentation/src/equations.py（リポジトリのルートで）
出力: docs/presentation/assets/eq/<名前>.png と sizes.json（スライド上の幅と高さ [px]）
"""

import json
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

OUT = Path(__file__).resolve().parent.parent / "assets" / "eq"
INK = "#202020"
SCALE = 3  # スライドの 1 px を 3 px で描く（288 dpi 相当）
DPI = 96 * SCALE  # 1 pt = DPI/72 px。スライド上では 1 pt = 4/3 px になる

# 名前: (mathtext, 文字の大きさ [pt])
EQUATIONS: dict[str, tuple[str, float]] = {
    # Yellow Paper（Berlin 版）式(187) の PoW 条件のうち、n の条件
    "yp_pow": (r"$n \leq \dfrac{2^{256}}{H_d}$", 30),
    "p_hash": (r"$p \approx \dfrac{1}{H_d}$", 30),
    "lam_total": (r"$\lambda = h\,p,\qquad T = \dfrac{1}{\lambda} = 600\ \mathrm{s}$", 30),
    "lam_i": (r"$\lambda_i = h_i\,p = \lambda\,w_i,\qquad w_i = \dfrac{h_i}{h}$", 30),
    "exp_cdf": (r"$P(X_i \leq t) = 1 - e^{-\lambda_i t}$", 30),
    # Decker & Wattenhofer (2013) 式(2)（原論文の離散時間の表現）
    "decker2": (r"$\Pr[F \geq 1] = 1 - (1 - P_b)^{\int_0^{\infty}(1 - f(t))\,dt}$", 30),
    "decker_cont": (
        r"$P(F \geq 1) = 1 - \exp\left[-\lambda \int_0^{\infty}(1 - f(t))\,dt\right]$",
        26,
    ),
    "cont_w": (
        r"$P(F \geq 1) = 1 - \exp\left[-\lambda \int_0^{\infty}(1 - f_w(t))\,dt\right]$",
        24,
    ),
    "decker3": (r"$1 - \left(1 - \dfrac{1}{633.68}\right)^{11.37} \approx 1.78\%$", 26),
    "f_uniform": (r"$f(t) = \dfrac{1}{N}\sum_{i} I_i(t)$", 28),
    "f_weighted": (r"$f_w(t) = \sum_{i} w_i\,I_i(t)$", 28),
    "indicator": (r"$I_i(t) = 0\ \ (t < t_i),\qquad I_i(t) = 1\ \ (t \geq t_i)$", 22),
    "integral_w": (
        r"$\int_0^{\infty}(1 - f_w(t))\,dt = \sum_i w_i \int_0^{\infty}(1 - I_i(t))\,dt"
        r" = \sum_i w_i\,t_i$",
        24,
    ),
    "final": (r"$P(F \geq 1) = 1 - \exp\left(-\lambda \sum_i w_i\,t_i\right)$", 34),
    "reduce": (
        r"$w_i = \dfrac{1}{N}\ \Rightarrow\ \sum_i w_i\,t_i = \dfrac{1}{N}\sum_i t_i$",
        24,
    ),
    "no_fork": (
        r"$P(F = 0) = \prod_i P(X_i \geq t_i) = \prod_i e^{-\lambda w_i t_i}$",
        24,
    ),
}


def render(name: str, tex: str, size: float) -> dict[str, float]:
    plt.rcParams.update({"mathtext.fontset": "stix", "font.family": "STIXGeneral"})
    fig = plt.figure(figsize=(0.01, 0.01))
    fig.text(0, 0, tex, fontsize=size, color=INK)
    path = OUT / f"{name}.png"
    fig.savefig(path, dpi=DPI, transparent=True, bbox_inches="tight", pad_inches=0.03)
    plt.close(fig)
    from matplotlib.image import imread

    h, w = imread(path).shape[:2]
    return {"w": w / SCALE, "h": h / SCALE, "pt": size}


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    sizes = {name: render(name, tex, size) for name, (tex, size) in EQUATIONS.items()}
    (OUT / "sizes.json").write_text(json.dumps(sizes, indent=2) + "\n", encoding="utf-8")
    for name, s in sizes.items():
        print(f"{name}: {s['w']:.0f} x {s['h']:.0f} px")


if __name__ == "__main__":
    main()
