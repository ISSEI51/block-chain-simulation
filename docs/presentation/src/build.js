// 卒業研究 進捗報告（2026-12-01）の資料を生成する。使い方: node src/build.js <出力.pptx>（通常は just build）
//
// - 座標・寸法は px（1280 x 720）。値は tokens.js と、このファイル冒頭の定数だけで決める。
// - 実験の数値は data/results/fork_probability_summary.json から読む（手で書き写さない）。
// - 数式は src/equations.py が書き出した画像（assets/eq/）を等倍で置く。
// - ページごとの「伝えること」は src/plan.md に書いてある。
const fs = require("fs");
const path = require("path");
const T = require("./tokens");
const kit = require("./kit/deckkit");
const figkit = require("./kit/figkit");

const OUT = process.argv[2] || "out/deck.pptx";
const ROOT = path.join(__dirname, "..");
const REPO = path.join(ROOT, "..", "..");
const { rect, cols, px } = kit;

// ---------------------------------------------------------------- データ
const R = JSON.parse(fs.readFileSync(path.join(REPO, "data/results/fork_probability_summary.json"), "utf8"));
const CASES = R.cases;
const SWEEP = R.assignments_independent;   // 補助実験は割り当てごとに別の乱数列で実行した結果を使う
const INDEP = R.cases_independent;
const pct = (v, d = 3) => `${(v * 100).toFixed(d)}%`;
const num = (v) => v.toLocaleString("en-US");
const EQ = JSON.parse(fs.readFileSync(path.join(ROOT, "assets/eq/sizes.json"), "utf8"));
const SRC = fs.readFileSync(path.join(REPO, "experiments/fork_probability.py"), "utf8");

// ---------------------------------------------------------------- 共通の定数
const C = T.color;
const PT = kit.PT2PX;
const A0 = { x: T.margin.x, y: T.frame.bodyTop, w: T.slide.w - 2 * T.margin.x, h: T.frame.bodyBottom - T.frame.bodyTop };
const LINE1 = kit.textHeight(1, T.type.body);           // 本文 1 行の枠
const LINE2 = kit.textHeight(2, T.type.body);
const CAP1 = Math.ceil(T.type.caption * PT * 1.45);       // 補足 1 行の枠
const NAV = ["背景", "先行研究", "課題とモデル", "実験", "考察"];
const MINER_COLOR = { A: C.role.finder.main, B: C.role.big.main, C: C.role.other.main, D: C.role.other.main, E: C.role.other.main };

// ---------------------------------------------------------------- 部品
function eq(S, name, x, y, opt = {}) {
  const e = EQ[name];
  const r = rect(opt.align === "center" ? x - e.w / 2 : opt.align === "right" ? x - e.w : x, opt.valign === "middle" ? y - e.h / 2 : y, e.w, e.h);
  S.image(path.join(ROOT, "assets/eq", `${name}.png`), r, { role: "equation", alt: opt.alt || name });
  return r;
}

// 出典の分類（4 種類）。付録A と同じ言葉を使う
const KIND = { ref: "文献の式", derived: "文献から導出", std: "標準的な確率論", def: "本研究の定義" };
function kindChip(S, kind, x, y) {
  return S.chip(KIND[kind], x, y, { size: T.type.note, fill: C.surface, color: C.muted, h: 22 });
}

function oval(deck, S, cx0, cy0, r, fill, line) {
  S.slide.addShape(deck.pres.shapes.OVAL, {
    objectName: `marker#${Math.round(cx0)}_${Math.round(cy0)}`,
    x: px(cx0 - r), y: px(cy0 - r), w: px(2 * r), h: px(2 * r),
    fill: { color: fill }, line: line ? { color: line, width: 1.2 } : { type: "none" },
  });
}

/** 未受信の割合の階段グラフ。series: [{ miners, weighted, color, dashed, fill }] */
function stepChart(S, r, series, opt = {}) {
  const tMax = opt.tMax || 8;
  const plot = rect(r.x + 56, r.y + 8, r.w - 56, r.h - 8 - 44);
  const X = (t) => plot.x + (plot.w * t) / tMax;
  const Y = (v) => plot.y + plot.h * (1 - v);
  [0, 0.5, 1].forEach((v) => {
    S.line(plot.x, Y(v), plot.x + plot.w, Y(v), { color: C.hair, w: 1 });
    S.text(v === 0.5 ? "0.5" : String(v), rect(r.x, Y(v) - 12, 48, 24), { role: "caption", align: "right" });
  });
  [0, 1, 3, 5, 7].forEach((t) => S.text(String(t), rect(X(t) - 20, plot.y + plot.h + 6, 40, 22), { role: "caption", align: "center" }));
  S.text("ブロック発見からの時間 t [s]", rect(plot.x, plot.y + plot.h + 26, plot.w, 22), { role: "caption", align: "center" });
  for (const s of series) {
    const ts = [...new Set([0, ...s.miners.map((m) => m.delay)])].sort((a, b) => a - b);
    const g = (t) => (s.weighted
      ? s.miners.filter((m) => t < m.delay).reduce((a, m) => a + m.share, 0)
      : s.miners.filter((m) => t < m.delay).length / s.miners.length);
    for (let k = 0; k < ts.length - 1; k++) {
      const v = g(ts[k]);
      if (s.fill && v > 0) S.box(rect(X(ts[k]), Y(v), X(ts[k + 1]) - X(ts[k]), Y(0) - Y(v)), { fill: s.fill, radius: 0, role: "area" });
    }
    for (let k = 0; k < ts.length - 1; k++) {
      const v = g(ts[k]), next = g(ts[k + 1]);
      S.line(X(ts[k]), Y(v), X(ts[k + 1]), Y(v), { color: s.color, w: s.w || 3, dashed: s.dashed, role: "step" });
      S.line(X(ts[k + 1]), Y(v), X(ts[k + 1]), Y(next), { color: s.color, w: s.w || 3, dashed: s.dashed, role: "step" });
    }
  }
  S.line(plot.x, plot.y + plot.h, plot.x + plot.w, plot.y + plot.h, { color: C.line, w: 1 });
  return { plot, X, Y };
}

function miner(name) {
  return name === "A" ? "A（発見者）" : name;
}

// ---------------------------------------------------------------- 図解（draw.io）
function figPath() {
  const W = 1168, H = 150, GAP = 32;
  const f = figkit.figure({ name: "P2_これまでの研究", w: W, h: H, tokens: T,
    alt: "Yellow Paper の学習、PoW の実装、実験1と実験2を経て、今回の通信遅延と分岐の研究に進んだ流れ。" });
  const boxes = cols(rect(0, 0, W, H), 4, GAP);
  const items = [
    ["Yellow Paper の学習", "PoW の条件と difficulty"],
    ["PoW の実装", "SHA-256・先頭の 0"],
    ["実験1・実験2", "幾何分布・改ざん検出"],
    ["今回：分岐の研究", "複数のマイナーと通信遅延"],
  ];
  const sub = T.type.caption * PT;
  const ids = items.map(([t, s], i) => (i === 3
    ? f.solid(t, boxes[i], "neutral", { sub: s, subSize: Math.round(sub) })
    : f.node(t, boxes[i], "neutral", { sub: s, subSize: Math.round(sub), subColor: C.muted })));
  for (let i = 0; i < 3; i++) f.arrow(ids[i], ids[i + 1], { exit: [1, 0.5], entry: [0, 0.5] });
  return f;
}

function figFork() {
  const W = 1168, H = 330;
  const f = figkit.figure({ name: "P3_分岐の仕組み", w: W, h: H, tokens: T,
    alt: "時刻0にマイナーAがブロックXを発見する。マイナーCはXを受信する時刻t_Cまで古い親の上で採掘を続け、その間に競合ブロックYを発見する。同じ親ブロックから2つの子ブロックができる。" });
  const body = Math.round(T.type.body * PT), cap = Math.round(T.type.caption * PT);
  // 時系列（左）
  const LABEL_W = 210, X0 = LABEL_W + 40, X1 = 690;
  const tC = 560, tau = 430;
  const laneA = 62, laneC = 178, axisY = 290;
  f.text("マイナー A（発見者）", 0, laneA, { align: "left", size: body, color: C.role.finder.main });
  f.text("マイナー C", 0, laneC, { align: "left", size: body, color: C.role.other.text });
  f.band({ x: X0, y: laneC - 24, w: tC - X0, h: 48 }, { fill: C.surface });
  f.text("X を知らず、古い親の上で採掘を続ける", (X0 + tC) / 2, laneC + 48, { size: cap, color: C.muted, bold: false });
  f.dot(X0, laneA, 10, C.role.finder.main);
  f.text("ブロック X を発見", X0 + 18, laneA - 30, { align: "left", size: cap, color: C.role.finder.text });
  f.dot(tau, laneC, 10, C.role.other.main);
  f.text("競合ブロック Y を発見", tau, laneC - 42, { size: cap, color: C.ink });
  f.link(tC, laneC - 30, tC, laneC + 30, { arrow: false, color: C.role.finder.main, w: 3 });
  f.text("X を受信", tC + 12, laneC - 14, { align: "left", size: cap, color: C.role.finder.text });
  f.link(X0 - 20, axisY, X1, axisY, { color: C.line, w: 2 });
  f.text("時間", X1 + 8, axisY, { align: "left", size: cap, color: C.muted });
  f.link(X0, axisY - 8, X0, axisY + 8, { arrow: false, color: C.line, w: 2 });
  f.link(tC, axisY - 8, tC, axisY + 8, { arrow: false, color: C.line, w: 2 });
  f.text("0", X0, axisY + 24, { size: cap, color: C.muted });
  f.text("t<sub>C</sub>（通信遅延）", tC, axisY + 24, { size: cap, color: C.muted });
  // ブロックの木（右）
  const BX = 800, BW = 150, BH = 56, CX = W - BW - 4;
  const parent = f.node("親ブロック", { x: BX, y: 120 - BH / 2 + 40, w: BW, h: BH }, "neutral");
  const x = f.node("X", { x: CX, y: 60, w: BW, h: BH }, "finder", { sub: "A が採掘", subSize: cap, subColor: C.role.finder.text });
  const y = f.node("Y", { x: CX, y: 200, w: BW, h: BH }, "neutral", { sub: "C が採掘", subSize: cap, subColor: C.muted });
  const midX = (BX + BW + CX) / 2;
  f.arrow(parent, x, { exit: [1, 0.5], entry: [0, 0.5], points: [[midX, 160], [midX, 88]] });
  f.arrow(parent, y, { exit: [1, 0.5], entry: [0, 0.5], points: [[midX, 160], [midX, 228]] });
  f.text("同じ親から 2 つ＝分岐", (BX + W) / 2, 296, { size: body, color: C.ink });
  return f;
}

function figProcess(H) {
  const W = 470;
  const f = figkit.figure({ name: "P12_シミュレーションの流れ", w: W, h: H, tokens: T,
    alt: "各マイナーの採掘時間を指数分布から生成し、受信時刻と比べ、受信前に成功したマイナーが1人以上いれば分岐と数える。これを100万回繰り返し、割合と信頼区間を求める。" });
  const LOOP = 120, NH = 76, GAP = (H - 4 * NH) / 3;
  const sub = Math.round(T.type.caption * PT);
  const items = [
    ["① 採掘時間を生成", "X<sub>i</sub> ~ Exp(λw<sub>i</sub>)"],
    ["② 受信時刻と比べる", "X<sub>i</sub> &lt; t<sub>i</sub> なら競合ブロック"],
    ["③ 分岐を判定", "1 人以上いれば F ≥ 1"],
    ["④ 割合を求める", "実験値と 95% 信頼区間"],
  ];
  const ids = items.map(([t, s], i) => f.node(t, { x: LOOP, y: i * (NH + GAP), w: W - LOOP - 4, h: NH }, i === 3 ? "primary" : "neutral",
    { sub: s, subSize: sub, subColor: C.muted }));
  for (let i = 0; i < 3; i++) f.arrow(ids[i], ids[i + 1], { exit: [0.5, 1], entry: [0.5, 0] });
  // ①〜③を試行の回数だけ繰り返す（左側に戻る線）
  const yTop = NH / 2, yBot = 2 * (NH + GAP) + NH / 2, lx = 100;
  f.arrow(ids[2], ids[0], { exit: [0, 0.5], entry: [0, 0.5], points: [[lx, yBot], [lx, yTop]], kind: "sub", color: C.muted });
  f.text("100 万回<br>繰り返す", lx - 12, (yTop + yBot) / 2, { size: sub, color: C.muted, align: "right" });
  return f;
}

// ---------------------------------------------------------------- スライド
(async () => {
  const PROC_H = 420;
  const figs = { path: figPath(), fork: figFork(), process: figProcess(PROC_H) };
  figkit.exportAll(path.join(ROOT, "drawio", "図解.drawio"), Object.values(figs), { guides: !!process.env.PD_GUIDES });

  const deck = kit.createDeck({ tokens: T, title: "PoW型ブロックチェーンにおける通信遅延と計算能力の偏りがチェーン分岐に与える影響", nav: NAV });

  // ---- 1. 表紙
  deck.cover({
    title: "PoW型ブロックチェーンにおける\n通信遅延と計算能力の偏りが\nチェーン分岐に与える影響",
    subtitle: "卒業研究 進捗報告",
    date: "2026年12月1日",
  });

  // ---- 2. これまでの研究
  {
    const s = deck.content({
      nav: 0, title: "PoW を実装し、採掘が確率的に起きることを確かめた",
      notes: [
        "これまでの研究の流れ。Yellow Paper（Berlin 版）で PoW の条件を学び、SHA-256 の先頭の 0 の個数を difficulty とする簡易な PoW を実装した。",
        "実験1では difficulty 3 で 2000 回採掘し、平均試行回数 4,239.8 回（理論値 4,096 回）、分布は幾何分布に従った。",
        "1台の計算機では分岐が起きないため、今回は複数のマイナーと通信遅延をモデルに入れる。PoS は対象外。",
      ],
    });
    const A = s.area;
    s.figure(figs.path, A.x, A.y);
    let y = A.y + figs.path.h + T.space.xxl;
    y = s.label("前回までに分かったこと", A.x, y, A.w, { gap: T.space.m });
    const rowsH = 40 + 6 + LINE1;
    const items = [
      ["採掘の試行回数は幾何分布に従う", "difficulty 3 で 2000 回：平均 4,239.8 回（理論値 4,096 回）"],
      ["採掘には「途中までの進み具合」がない", "無記憶性。今回、採掘時間を指数分布で表す根拠になる"],
      ["1 台の計算機では分岐が起きない", "分岐を調べるには、複数のマイナーと通信遅延が必要"],
    ];
    items.forEach(([h, d], i) => s.numbered(i + 1, h, A.x, y + i * (rowsH + T.space.m), A.w, { desc: d }));
  }

  // ---- 3. 分岐とは
  {
    const s = deck.content({
      nav: 0, title: "受信が遅れる間に別のマイナーが採掘すると、分岐が起きる",
      notes: [
        "マイナー A がブロック X を見つけても、X がほかのマイナーに届くまでには通信遅延がある。",
        "C は X を受信する時刻 t_C までは X を知らないので、古い親ブロックの上で採掘を続ける。その間に C が採掘に成功すると、同じ親を持つブロックが 2 つになる。これが分岐（fork）。",
        "本研究が扱うのは、競合ブロックが 1 つ以上生まれるかどうかまで。その後どちらの枝が残るか（最長チェーンの選択）、孤立ブロック率は扱わない。",
      ],
    });
    const A = s.area;
    s.figure(figs.fork, A.x, A.y);
    const y = A.y + figs.fork.h + T.space.xl;
    s.text("通信遅延が長いほど、古い親の上で採掘が続く時間が長くなり、分岐が起きやすい", rect(A.x, y, A.w, LINE1), { role: "body", bold: true });
    s.note("※ 本研究は「競合ブロックが生まれるか」までを扱う。分岐後にどちらの枝が残るか（チェーンの選択）は扱わない", A.x, y + LINE1 + T.space.m, A.w);
  }

  // ---- 4. 先行研究
  {
    const s = deck.content({
      nav: 1, title: "Decker らは分岐率 1.69% を観測し、1.78% と予測した",
      notes: [
        "Decker & Wattenhofer (2013), Information Propagation in the Bitcoin Network（IEEE P2P 2013）。",
        "目的: Bitcoin の分岐の主な原因がブロックの伝播遅延であるという推測を検証すること（Abstract, Sec. IV）。",
        "観測方法: Bitcoin のプロトコルを実装した計測用ノードで多数のノードに接続し、inv メッセージ（ブロックを持っているという通知）を受け取った時刻を記録した（Sec. III-B）。",
        "高さ 180,000 から 10,000 ブロックの間に 169 回の分岐を観測し、分岐率 r = 1.69%（Sec. IV-A, p.6）。",
        "モデルの予測: 1 − (1 − 1/633.68)^11.37 ≈ 1.78%（式(3), Sec. IV-C, p.8）。観測より約 5% 大きい。",
        "ノードがブロックを受信するまでの時間（最初の通知からの時間）は中央値 6.5 秒、平均 12.6 秒（Sec. III-B, p.5）。",
        "これらは先行研究の値であり、本研究の実験値ではない。",
      ],
    });
    const A = s.area;
    const [left, right] = kit.split(A, [1, 1], T.gap.col2);
    let y = s.label("観測：実際の Bitcoin ネットワーク", left.x, left.y, left.w);
    const st1 = s.stat("1.69", "%", "10,000 ブロック中 169 回の分岐", rect(left.x, y, left.w, 0), { labelLines: 1 });
    y += st1 + T.space.xl;
    const obs = [
      "計測用ノードで多数のノードに接続",
      "ブロック受信の通知の時刻を記録",
      "受信までの時間：中央値 6.5 s、平均 12.6 s",
    ];
    obs.forEach((t, i) => s.text(`・${t}`, rect(left.x, y + i * (LINE1 + T.space.s), left.w, LINE1), { role: "body" }));
    let yr = s.label("モデル：通信遅延から計算した予測", right.x, right.y, right.w);
    const st2 = s.stat("1.78", "%", "原論文の式(3)", rect(right.x, yr, right.w, 0), { color: C.uniform });   // 先行研究のモデルは均等モデルの色
    yr += st2 + T.space.xl;
    const p4lines = ["観測した伝播時間を、次のページの式(2)に", "代入して計算した値", "観測値との差は 0.09 ポイント（相対 約 5%）"];
    p4lines.forEach((t, i) => s.text(t, rect(right.x, yr + i * (LINE1 + T.space.s), right.w, LINE1), { role: "body", name: `p4r#${i + 1}` }));
    s.note("出典: Decker & Wattenhofer (2013) Sec. III-B, IV-A, IV-C（著者版 PDF p.5–8）。いずれも先行研究の値で、本研究の実験値ではない",
      A.x, A.y + A.h - kit.textHeight(1, T.type.note), A.w);
  }

  // ---- 5. 先行研究の数理モデル
  {
    const s = deck.content({
      nav: 1, title: "分岐確率は「まだ受信していない割合」の積分で決まる",
      notes: [
        "原論文の式(2)（Sec. IV-B, p.7）。F は、あるブロックが伝播している間に見つかる競合ブロックの数。P_b は 1 秒間にネットワーク全体でブロックが見つかる確率で、式(1)では P_b ≈ 1/600。",
        "f(t) は時刻 t にブロックを受信済みのノードの割合（f(t) = E[I(t)]·n⁻¹）。1 − f(t) は未受信の割合。",
        "未受信のノードだけが古い親の上で採掘を続けるので、競合ブロックを作れる。各秒に競合ブロックが生まれない確率を (1 − P_b) の (1 − f) 乗とし、すべての秒について掛け合わせると、指数が ∫(1 − f(t))dt になる。",
        "∫(1 − f(t))dt は『ネットワーク全体が未受信だった時間を、人数の割合で換算したもの』で、単位は秒。受信時刻の平均に等しい。",
        "本研究では、λ = 1/T の連続時間の表現 1 − exp(−λ∫(1 − f)dt) を使う。P_b = 1 − e^(−λ) とおけば 2 つは厳密に一致する。P_b ≈ 1/T と近似した場合の差は、今回の条件で相対 0.1% 未満。",
      ],
    });
    const A = s.area;
    const e1 = eq(s, "decker2", A.x, A.y);
    kindChip(s, "ref", e1.x + e1.w + T.space.l, A.y + (e1.h - 22) / 2);
    s.text("Decker & Wattenhofer の式(2)", rect(e1.x + e1.w + T.space.l + 104, A.y + (e1.h - CAP1) / 2, 320, CAP1), { role: "caption" });
    const defs = [
      ["F", "伝播中に見つかる競合ブロックの数"],
      ["P_b", "1 秒間にネットワーク全体でブロックが見つかる確率（≈ 1/600）"],
      ["f(t)", "時刻 t にブロックを受信済みのノードの割合"],
    ];
    let y = e1.y + e1.h + T.space.s;
    defs.forEach(([sym, d], i) => {
      s.text(sym, rect(A.x, y + i * (LINE1 + T.space.xs), 80, LINE1), { role: "body", bold: true, name: `sym#${i + 1}` });
      s.text(d, rect(A.x + 88, y + i * (LINE1 + T.space.xs), A.w - 88, LINE1), { role: "body", name: `def#${i + 1}` });
    });
    y += 3 * (LINE1 + T.space.xs) + T.space.m;
    const [l, r] = kit.split(rect(A.x, y, A.w, A.y + A.h - y), [1, 1], T.gap.col2);
    // 左: 階段グラフ（ケース1の例）
    s.text("未受信の割合（5 人が 0, 1, 3, 5, 7 s で受信する例）", rect(l.x, l.y, l.w, CAP1), { role: "caption" });
    const g = stepChart(s, rect(l.x, l.y + CAP1 + T.space.s, l.w, l.h - CAP1 - T.space.s),
      [{ miners: CASES[0] && Object.keys(CASES[0].delays).map((k) => ({ share: CASES[0].shares[k], delay: CASES[0].delays[k] })), weighted: false, color: C.uniform, dashed: true, fill: C.surface }]);
    s.text("面積 = 3.2 s", rect(g.X(1.4), g.Y(0.3) - 12, 160, 26), { role: "caption", color: C.ink, bold: true });
    // 右: 積分する理由
    let yr = s.label("なぜ積分するのか", r.x, r.y, r.w);
    const step = 34 + 6 + LINE2;
    s.numbered(1, "未受信のノードだけが競合できる", r.x, yr, r.w, { desc: "受信前は古い親の上で採掘を続けるため", descLines: 1 });
    yr += 34 + 6 + LINE1 + T.space.m;
    s.numbered(2, "未受信の時間を足し合わせる", r.x, yr, r.w, { desc: "割合 × 時間の和 = ∫(1 − f)dt [s]", descLines: 1 });
    yr += 34 + 6 + LINE1 + T.space.m;
    s.text("連続時間の表現（λ = 1/T、T：平均ブロック間隔）", rect(r.x, yr, r.w, CAP1), { role: "caption" });
    eq(s, "decker_cont", r.x, yr + CAP1 + T.space.xs);
    void step;
  }

  // ---- 6. 先行研究の仮定と疑問
  {
    const s = deck.content({
      nav: 1, title: "先行研究は「計算能力は全ノードに均等」と仮定している",
      notes: [
        "引用1は式(2)の直後（Sec. IV-B, p.7）。式(2)で、未受信の『ノードの割合』を、そのまま『競合ブロックを作れる計算能力の割合』として使うために必要な仮定。",
        "引用2は Sec. IV-C（p.8）。著者自身が、予測が観測より少し大きい理由の候補として、この仮定を挙げている（possibly、つまり推測として）。",
        "実際のネットワークでは、マイナーごとに計算能力は異なる。そこで、計算能力が均等でない場合に結果がどう変わるかを調べる。",
      ],
    });
    const A = s.area;
    const quotes = [
      ["Sec. IV-B（式(2)の直後）, p.7",
        "“Notice that this last step requires the simplifying assumption that the probability of node finding a block is distributed uniformly at random among all nodes.”",
        "式(2)は、ブロックを見つける確率が全ノードに一様という単純化した仮定を必要とする"],
      ["Sec. IV-C, p.8",
        "“The slightly higher predicted probability is possibly due to the assumption that the computational power is uniformly distributed over all nodes in the network.”",
        "予測が観測より少し大きいのは、計算能力が全ノードに均等という仮定のためかもしれない"],
    ];
    let y = A.y;
    const QL = kit.textHeight(2, T.type.body);
    for (const [where, en, ja] of quotes) {
      s.text(where, rect(A.x, y, A.w, CAP1), { role: "caption", bold: true });
      y += CAP1 + T.space.s;
      s.text(en, rect(A.x, y, A.w, QL), { role: "body", lines: 2 });
      y += QL + T.space.xs;
      s.text(`（訳）${ja}`, rect(A.x, y, A.w, LINE1), { role: "body", name: "translation" });
      y += LINE1 + T.space.xl;
    }
    s.line(A.x, y, A.x + A.w, y, { color: C.hair, w: 1 });
    y += T.space.xl;
    s.text("疑問", rect(A.x, y, 120, kit.textHeight(1, T.type.lead)), { role: "lead", color: C.muted });
    s.text("計算能力が均等でないとき、分岐確率はどう変わるのか", rect(A.x + 120, y, A.w - 120, kit.textHeight(1, T.type.lead)), { role: "lead" });
    s.note("出典: Decker & Wattenhofer (2013)（著者版 PDF）。原文を引用し、訳は発表者による", A.x, A.y + A.h - kit.textHeight(1, T.type.note), A.w);
  }

  // ---- 7. 研究課題と仮説
  {
    const s = deck.content({
      nav: 2, title: "大きいマイナーへの到着が遅いほど、分岐しやすいと予想した",
      notes: [
        "研究課題: 平均通信遅延が同じであっても、マイナーの計算能力の分布によって分岐発生確率は変化するのか。",
        "予想の理由: 未受信の間も採掘を続けるので、計算能力の大きいマイナーが長く未受信でいるほど、競合ブロックが生まれやすいはず。",
        "比較の基準は、計算能力が均等な場合（先行研究の仮定）。この予想は実験の前に立てたもので、結果に合わせて変えていない。",
      ],
    });
    const A = s.area;
    let y = s.label("研究課題", A.x, A.y, A.w, { gap: T.space.m });
    const LEAD2 = kit.textHeight(2, T.type.lead);
    s.text("平均通信遅延が同じでも、計算能力の分布によって\n分岐の発生確率は変わるのか", rect(A.x, y, A.w, LEAD2), { role: "lead", lines: 2 });
    y += LEAD2 + T.space.xxl;
    y = s.label("仮説（実験の前に立てた予想。比較の基準は計算能力が均等な場合）", A.x, y, A.w, { gap: T.space.m });
    const H1 = 34 + 6 + LINE1;
    s.numbered(1, "計算能力の大きいマイナーが早く受信する → 分岐確率は下がる", A.x, y, A.w, { desc: "未受信のまま採掘を続ける計算能力が小さくなるため" });
    y += H1 + T.space.l;
    s.numbered(2, "計算能力の大きいマイナーが遅く受信する → 分岐確率は上がる", A.x, y, A.w, { desc: "未受信のまま採掘を続ける計算能力が大きくなるため" });
  }

  // ---- 8. ブロック発見率
  {
    const s = deck.content({
      nav: 2, title: "ブロック発見率は計算能力に比例し、λ_i = λw_i になる",
      notes: [
        "① Yellow Paper（Berlin 版 934279c）Sec. 11.5 の式(187)。n は PoW 関数の出力（疑似乱数）、H_d は difficulty。同じ条件は Sec. 4.3.4 の式(55)にもある。",
        "② n が 0〜2^256 − 1 の整数に一様に分布すると仮定すると、条件を満たす値の数は ⌊2^256/H_d⌋ + 1 個なので、1 回の成功確率は p ≈ 1/H_d。Yellow Paper 自体は『解を見つける時間の期待値は H_d に比例する』と書いている。",
        "③ 1 秒あたり h 回ハッシュを計算すると、1 秒あたりの成功回数の期待値は λ = hp。p が非常に小さく試行回数が多いので、成功はポアソン過程（単位時間に平均 λ 回、独立に起きる）で近似できる。T = 1/λ は平均ブロック生成間隔。本研究では Bitcoin の目標値 600 秒を使う（Decker らの Sec. II-B）。",
        "④ マイナー i のハッシュレートを h_i とすると λ_i = h_i p = λ (h_i/h) = λ w_i。",
        "⑤ ポアソン過程で次の成功までの時間 X_i は指数分布 Exp(λ_i) に従う。指数分布には無記憶性があり、それまでの採掘の経過に関係なく、残りの時間も同じ分布に従う。",
        "注意: 式(187)は Ethereum の PoW（Ethash）の式。ここでは『ハッシュ値が目標値以下なら成功』という PoW に共通の構造の例として使い、ブロック間隔は Bitcoin の値を使っている。",
      ],
    });
    const A = s.area;
    const rows = [
      ["yp_pow", "PoW の成立条件", "ref", "YP Sec. 11.5 式(187)。n：PoW の出力"],
      ["p_hash", "1 回の成功確率（n が一様と仮定）", "derived", "H_d：難易度（difficulty）"],
      ["lam_total", "ネットワーク全体のブロック発見率", "std", "h：ハッシュレート。T は Bitcoin の値"],
      ["lam_i", "マイナー i の発見率（w_i：占有率）", "derived", ""],
      ["exp_cdf", "次の発見までの時間は指数分布", "std", ""],
    ];
    const EQ_X = A.x + 560;
    const rowH = (A.h - 4 * T.space.s) / rows.length;
    rows.forEach(([name, text, kind, src], i) => {
      const top = A.y + i * (rowH + T.space.s);
      const cyy = top + rowH / 2;
      s.text(`${["①", "②", "③", "④", "⑤"][i]} ${text}`, rect(A.x, cyy - LINE1 / 2 - 12, 540, LINE1), { role: "body", name: `steptext#${i + 1}` });
      const chip = kindChip(s, kind, A.x + 30, cyy + 16);
      if (src) s.text(src, rect(chip.x + chip.w + T.space.s, cyy + 16, 540 - chip.w - 40, 22), { role: "note", name: `stepsrc#${i + 1}` });
      eq(s, name, EQ_X, cyy, { valign: "middle" });
      if (i < rows.length - 1) s.line(A.x, top + rowH + T.space.s / 2, A.x + A.w, top + rowH + T.space.s / 2, { color: C.hair, w: 1, role: "rowrule" });
    });
  }

  // ---- 9. 数える対象を変える
  {
    const c3 = CASES[2];
    const ms = Object.keys(c3.delays).map((k) => ({ name: k, share: c3.shares[k], delay: c3.delays[k] }));
    const s = deck.content({
      nav: 2, title: "未受信の割合を「人数」ではなく「計算能力」で数える",
      notes: [
        "先行研究の f(t) は、受信済みのノードの人数の割合。計算能力が均等なら、人数の割合と計算能力の割合は同じになる。",
        "本研究では、受信済みのマイナーが持つ計算能力の割合 f_w(t) = Σ w_i I_i(t) を使う。I_i(t) はマイナー i が時刻 t に受信済みなら 1、未受信なら 0 の指示関数。",
        `右の例はケース3（B が 40% の計算能力を持ち、7 秒で受信）。人数で数えると面積は ${c3.mean_delay_all.toFixed(1)} s、計算能力で数えると ${c3.weighted_delay.toFixed(1)} s になる。B が長く未受信のため、計算能力で数えた面積のほうが大きい。`,
        "f_w(t) は本研究で定義した量であり、原論文には書かれていない。",
      ],
    });
    const A = s.area;
    const [l, r] = kit.split(A, [1, 1], T.gap.col2);
    let y = s.label("先行研究：人数の割合（t_i が固定の場合）", l.x, l.y, l.w);
    const e1 = eq(s, "f_uniform", l.x, y);
    y += e1.h + T.space.xl;
    y = s.label("本研究：受信済みの計算能力の割合", l.x, y, l.w);
    const e2 = eq(s, "f_weighted", l.x, y);
    kindChip(s, "def", e2.x + e2.w + T.space.l, e2.y + (e2.h - 22) / 2);
    y += e2.h + T.space.m;
    eq(s, "indicator", l.x, y);
    y += EQ.indicator.h + T.space.xl;
    s.text("均等（w_i = 1/N）なら 2 つの割合は一致する", rect(l.x, y, l.w, LINE1), { role: "body" });
    // 右: ケース3の階段グラフ
    s.text("未受信の割合（ケース3：B が 40%、7 s で受信）", rect(r.x, r.y, r.w, CAP1), { role: "caption", bold: true, color: C.ink });
    const chartTop = r.y + CAP1 + T.space.m;
    const legendY = chartTop;
    s.line(r.x + 56, legendY + 11, r.x + 96, legendY + 11, { color: C.uniform, w: 3, dashed: true, role: "legend" });
    s.text(`人数 ${c3.mean_delay_all.toFixed(1)} s`, rect(r.x + 104, legendY, 150, 22), { role: "caption", color: C.ink });
    s.line(r.x + 270, legendY + 11, r.x + 310, legendY + 11, { color: C.model, w: 3, role: "legend" });
    s.text(`計算能力 ${c3.weighted_delay.toFixed(1)} s（面積）`, rect(r.x + 318, legendY, 240, 22), { role: "caption", color: C.role.model.text, bold: true });
    const g = stepChart(s, rect(r.x, legendY + 34, r.w, r.y + r.h - legendY - 34), [
      { miners: ms, weighted: true, color: C.model, fill: C.role.model.tint },
      { miners: ms, weighted: false, color: C.uniform, dashed: true, w: 2.5 },
    ]);
    s.text("B のみ", rect(g.X(5.05), g.Y(0.1) - 12, g.X(7) - g.X(5.05), 24), { role: "caption", color: C.role.big.main, bold: true, align: "center" });
  }

  // ---- 10. 分岐確率の式
  {
    const s = deck.content({
      nav: 2, title: "分岐確率は 1 − exp(−λΣw_i t_i) になる",
      notes: [
        "① 先行研究の連続時間の表現の f(t) を f_w(t) に置き換える。",
        "② Σ w_i = 1 なので 1 − f_w(t) = Σ w_i (1 − I_i(t))。1 − I_i(t) は 0 ≤ t < t_i で 1、それ以外で 0 なので、積分すると t_i（未受信だった時間の長さ）。和と積分は有限個の和なので入れ替えてよい。",
        "③ よって P(F ≥ 1) = 1 − exp(−λ Σ w_i t_i)。単位は λ [1/s] × t_i [s] で無次元。",
        "④ w_i = 1/N を代入すると Σ w_i t_i = (1/N) Σ t_i となり、先行研究の式（人数で数えた積分）に一致する。",
        "⑤ 別の導き方: マイナー i が受信前に採掘に成功しない確率は P(X_i ≥ t_i) = e^(−λ w_i t_i)。マイナーごとに独立なので掛け合わせると同じ式になる。この形が、シミュレーションで判定している内容そのもの。",
        "成立条件: 採掘がポアソン過程、受信時刻 t_i が固定、受信したらすぐ新しいブロックの上で採掘する、A が最初に発見したという条件付き。",
      ],
    });
    const A = s.area;
    const LBL = CAP1;
    const steps = [
      ["① f(t) を f_w(t) に置き換える", "cont_w", "derived"],
      ["② 1 − I_i(t) の積分は、未受信だった時間 t_i", "integral_w", "derived"],
      ["③ 分岐確率（本研究で使う式）", "final", "derived"],
      ["④ 均等（w_i = 1/N）なら先行研究の式に一致する", "reduce", "derived"],
    ];
    let y = A.y;
    steps.forEach(([label, name, kind], i) => {
      s.text(label, rect(A.x, y, 700, LBL), { role: "caption", bold: true, color: C.ink, name: `steplabel#${i + 1}` });
      y += LBL + T.space.xs;
      if (name === "final") {
        const e = EQ.final;
        const box = rect(A.x, y, e.w + 2 * T.space.l, e.h + 2 * T.space.s);
        s.box(box, { fill: C.role.model.tint, radius: T.radius.box, role: "highlight" });
        eq(s, name, A.x + T.space.l, y + T.space.s);
        y += box.h + T.space.l;
      } else {
        eq(s, name, A.x + T.space.l, y);
        y += EQ[name].h + T.space.l;
      }
      void kind;
    });
    // 右: 別の導き方と単位の確認
    const rx = A.x + 760, rw = A.w - 760;
    let yr = A.y;
    s.text("⑤ 別の導き方（確認）", rect(rx, yr, rw, LBL), { role: "caption", bold: true, color: C.ink });
    yr += LBL + T.space.xs;
    eq(s, "no_fork", A.x + A.w, yr, { align: "right" });
    yr += EQ.no_fork.h + T.space.s;
    s.text("各マイナーが受信前に成功しない確率の積。\nシミュレーションはこの事象を数える", rect(rx, yr, rw, kit.textHeight(2, T.type.caption)), { role: "caption", lines: 2 });
    yr += kit.textHeight(2, T.type.caption) + T.space.xl;
    s.text("単位の確認", rect(rx, yr, rw, LBL), { role: "caption", bold: true, color: C.ink });
    yr += LBL + T.space.xs;
    s.text("λ [1/s] × w_i t_i [s] → 無次元", rect(rx, yr, rw, LINE1), { role: "body" });
  }

  // ---- 11. 実験の設計
  {
    const s = deck.content({
      nav: 3, title: "平均遅延を 3.2 秒にそろえ、B の受信時刻を入れ替えた",
      notes: [
        "条件は、現実の観測値ではなく、変数の影響を比べるために設定した仮想条件。",
        "3 ケースとも受信時刻の集合は {0, 1, 3, 5, 7} 秒。発見者 A を含む単純平均は 3.2 秒。原論文の f(t) は全ノード（発見者を含む）で定義されるので、均等モデルには 3.2 秒を使う。A を除いた平均 4 秒を使うと、A を除く 4 人で計算能力の 100% を持つことになり、A の 20% と矛盾する。",
        "ケース2とケース3は、計算能力の分布（20, 40, 20, 10, 10%）も受信時刻の分布も同じ。B と E の受信時刻を入れ替えただけ。均等モデルは 3 ケースとも同じ値を予測する。",
        "平均ブロック生成間隔 T = 600 秒は Bitcoin の目標値（Decker らの Sec. II-B: 平均 10 分に 1 ブロック）。",
        "試行回数 100 万回: 分岐確率 p ≈ 0.5% のとき標準誤差は √(p(1−p)/n) ≈ 0.007 ポイント、95% 信頼区間の半幅は約 0.014 ポイント（相対 3% 弱）。ケース間の差（0.13 ポイント以上）を見分けるのに十分。",
        "乱数シード 42 は実験前に決めた値で、結果を見て変えていない。",
      ],
    });
    const A = s.area;
    const TW = 700;
    const head = ["マイナー", "ケース1", "ケース2", "ケース3"];
    const cell = (c, k) => `${Math.round(c.shares[k] * 100)}%・${c.delays[k]} s`;
    const body = ["A", "B", "C", "D", "E"].map((k) => [miner(k), ...CASES.map((c) => cell(c, k))]);
    const rowsData = [head, ...body,
      ["単純平均", ...CASES.map((c) => `${c.mean_delay_all.toFixed(1)} s`)],
      ["Σ w_i t_i", ...CASES.map((c) => `${c.weighted_delay.toFixed(1)} s`)]];
    const ROW = 46;
    const CAP2 = kit.textHeight(2, T.type.caption) + 8;   // 下付き文字の分だけ行が高くなる
    s.text("各セルは「占有率 w_i・受信時刻 t_i」\nケース2：B が早く受信、ケース3：B が遅く受信", rect(A.x, A.y, TW, CAP2), { role: "caption", lines: 2 });
    const tb = s.table(rowsData, rect(A.x, A.y + CAP2 + T.space.s, TW, ROW * rowsData.length), { colW: [160, 180, 180, 180], rowH: ROW, size: T.type.caption, totalRow: true });
    // B の行を強調（色だけに頼らず、行の名前でも示す）
    s.box(rect(A.x, A.y + CAP2 + T.space.s + 2 * ROW, TW, ROW), { line: C.role.big.main, lineW: 2, radius: 0, role: "rowmark" });
    s.chip("仮想条件（観測値ではない）", A.x, tb.y + tb.h + T.space.m, { size: T.type.caption, fill: C.surface, color: C.ink });
    // 右: 比較できる理由
    const rx = A.x + TW + T.gap.col2, rw = A.w - TW - T.gap.col2;
    let y = s.label("この条件で仮説を検証できる理由", rx, A.y, rw);
    const R1 = 34 + 6 + LINE2;
    s.numbered(1, "平均はすべて 3.2 s", rx, y, rw, { desc: "均等モデルの予測は\n3 ケースとも同じ", descLines: 2 });
    y += R1 + T.space.l;
    s.numbered(2, "2 と 3 は分布も同じ", rx, y, rw, { desc: "違いは B と E の\n受信時刻の入れ替えだけ", descLines: 2 });
    y += R1 + T.space.l;
    s.numbered(3, "条件は共通", rx, y, rw, { desc: "T = 600 s、各 100 万回、\n乱数シード 42", descLines: 2 });
  }

  // ---- 12. 実験の処理
  {
    const s = deck.content({
      nav: 3, title: "採掘時間を指数分布から生成し、受信前の成功を分岐と数えた",
      notes: [
        "コードは experiments/fork_probability.py の simulate()。分岐確率の式は使わず、乱数で生成した採掘時間 X_i と受信時刻 t_i の比較だけで数える。",
        "① rng.expovariate(rate) は、生成率 rate = λ w_i の指数分布から乱数を 1 つ生成する（Python 標準ライブラリ random）。",
        "② mining_time < delay は『受信より前に採掘に成功した』。発見者 A は t_A = 0 なので条件を満たさない。",
        "③ 1 人以上いれば分岐。④ 100 万回のうち分岐した割合が実験値。信頼区間は Wilson のスコア区間（95%）。",
        "計算能力 0 のマイナーは乱数を生成しない（生成率 0 の指数分布は定義できない）。BlockSim も hashPower > 0 のときだけ次の採掘を予定する（付録B）。",
        "BlockSim のコードは転用していない（リポジトリに LICENSE がない）。指数分布で採掘時間を表すモデルの考え方だけを参考にした。",
      ],
    });
    const A = s.area;
    s.figure(figs.process, A.x, A.y + 8);
    const CODE = [
      "rng = random.Random(seed)",
      "block_rate = 1.0 / block_interval",
      "active = [(i, block_rate * m.share, m.delay) ...]",
      "for _ in range(trials):",
      "    count = 0",
      "    for i, rate, delay in active:",
      "        mining_time = rng.expovariate(rate)",
      "        if mining_time < delay:",
      "            count += 1",
      "    if count >= 1:",
      "        forks += 1",
    ];
    const MARK = { 6: "①", 7: "②", 9: "③" };
    // スライドのコードが実際のコードと一致していることを確かめる（「...」で省略した行は前半だけ照合する）
    for (const line of CODE) {
      const key = line.replace(/ \.\.\.\]$/, "").trim();
      if (!SRC.includes(key)) throw new Error(`スライドのコードが experiments/fork_probability.py にない: ${line}`);
    }
    const cx0 = A.x + figs.process.w + T.gap.col2 + 8, cw = A.x + A.w - cx0;
    const CODE_PT = T.type.caption, CL = Math.round(CODE_PT * PT * 1.45);
    s.text("experiments/fork_probability.py の simulate()（抜粋）", rect(cx0, A.y, cw, CAP1), { role: "caption" });
    const codeBox = rect(cx0, A.y + CAP1 + T.space.s, cw, CODE.length * CL + 2 * T.space.m);
    s.box(codeBox, { fill: C.surface, radius: T.radius.box, role: "codebox" });
    CODE.forEach((line, i) => {
      s.slide.addText(line, {
        objectName: `code#${i + 1}`, isTextBox: true, x: px(cx0 + T.space.m), y: px(codeBox.y + T.space.m + i * CL), w: px(cw - 2 * T.space.m), h: px(CL),
        fontFace: "Menlo", fontSize: CODE_PT, color: C.ink,
        bold: !!MARK[i], margin: 0, valign: "middle",
      });
      if (MARK[i]) s.text(MARK[i], rect(codeBox.x + codeBox.w - T.space.m - 28, codeBox.y + T.space.m + i * CL, 28, CL), { role: "caption", color: C.ink, bold: true, align: "right", name: `codemark#${i + 1}` });
    });
    let y = codeBox.y + codeBox.h + T.space.l;
    s.text("コードは分岐確率の式を使わない。\nX_i < t_i を数えた結果を、あとで理論値と比べる", rect(cx0, y, cw, LINE2 + 12), { role: "body", lines: 2 });
  }

  // ---- 13. 実験結果
  {
    const s = deck.content({
      nav: 3, title: "実験値は重み付きモデルと一致し、均等モデルとは異なった",
      notes: [
        ...CASES.map((c) => `${c.label}: 実験値 ${pct(c.simulated_probability, 4)}（${num(c.forks)} / ${num(c.trials)}）、95% 信頼区間 ${pct(c.ci95_low, 4)}〜${pct(c.ci95_high, 4)}、重み付きモデル ${pct(c.weighted_probability, 4)}（z = ${c.z_vs_weighted.toFixed(2)}）、均等モデル ${pct(c.uniform_probability, 4)}（z = ${c.z_vs_uniform.toFixed(2)}）。`),
        "z は（実験値 − 理論値）÷ 理論値のもとでの標準誤差 √(p(1−p)/n)。|z| < 1.96 なら、差は 95% の範囲の統計的なばらつきで説明できる。",
        "3 ケースとも実験値が重み付きモデルよりわずかに小さい。3 ケースで同じ乱数列（シード 42）を使ったため誤差が相関しており、同じ向きになりやすい。相関の根拠: C の占有率と受信時刻は 3 ケースで同じで、C の競合ブロックは 3 ケースとも 966 個（期待値 999.5）だった。",
        ...INDEP.map((c) => `確認のため、シード 42 から作ったケースごとに別のシードで再実行した（独立な乱数列）。${c.label}: ${pct(c.simulated_probability, 4)}、z（重み付き）= ${c.z_vs_weighted.toFixed(2)}。`),
        "均等モデル（先行研究の式を計算能力が均等として使ったもの）は 3 ケースとも 0.532% を予測するが、ケース2・3の実験値はそこから大きく外れた。",
      ],
    });
    const A = s.area;
    const chartH = 300;
    const legendY = A.y;
    // 凡例（色と線種の両方で区別する）
    const LG = [[C.model, false, "重み付きモデル"], [C.uniform, true, "均等モデル（先行研究）"], [C.exp, null, "実験値と 95% 信頼区間（点より狭い）"]];
    s.text("縦軸：分岐確率", rect(A.x, legendY, 150, 22), { role: "caption", color: C.ink, bold: true, name: "yaxis" });
    let lx = A.x + 190;
    LG.forEach(([col, dashed, label]) => {
      if (dashed === null) {
        oval(deck, s, lx + 20, legendY + 11, 7, col, "FFFFFF");
      } else {
        s.line(lx, legendY + 11, lx + 40, legendY + 11, { color: col, w: 3, dashed, role: "legend" });
      }
      s.text(label, rect(lx + 50, legendY, kit.measure(label, T.type.caption) + 40, 22), { role: "caption", color: C.ink });
      lx += 50 + kit.measure(label, T.type.caption) + 48;
    });
    const plot = rect(A.x + 64, legendY + 40, A.w - 64 - 8, chartH - 40 - 40);
    const vmax = 0.008;
    const Y = (v) => plot.y + plot.h * (1 - v / vmax);
    [0, 0.002, 0.004, 0.006, 0.008].forEach((v) => {
      s.line(plot.x, Y(v), plot.x + plot.w, Y(v), { color: C.hair, w: 1, role: "grid" });
      s.text(`${(v * 100).toFixed(1)}%`, rect(A.x, Y(v) - 11, 56, 22), { role: "caption", align: "right" });
    });
    const band = plot.w / 3;
    const names = ["ケース1：均等", "ケース2：B が早く受信", "ケース3：B が遅く受信"];
    CASES.forEach((c, i) => {
      const cxx = plot.x + band * (i + 0.5), half = 96;
      s.line(cxx - half, Y(c.uniform_probability), cxx + half, Y(c.uniform_probability), { color: C.uniform, w: 3, dashed: true, role: "uniform" });
      s.line(cxx - half, Y(c.weighted_probability), cxx + half, Y(c.weighted_probability), { color: C.model, w: 3.5, role: "weighted" });
      s.line(cxx, Y(c.ci95_low), cxx, Y(c.ci95_high), { color: C.exp, w: 2.5, role: "ci" });
      [c.ci95_low, c.ci95_high].forEach((v) => s.line(cxx - 8, Y(v), cxx + 8, Y(v), { color: C.exp, w: 2.5, role: "cicap" }));
      oval(deck, s, cxx, Y(c.simulated_probability), 7, C.exp, "FFFFFF");
      s.text(names[i], rect(cxx - band / 2, plot.y + plot.h + 10, band, 24), { role: "caption", color: C.ink, align: "center" });
      if (i === 0) s.text("2 つのモデルは同じ値", rect(cxx - half - 20, Y(c.weighted_probability) - 30, 2 * half + 40, 22), { role: "caption", align: "center", name: "samevalue" });
    });
    // 表
    const head = ["", "均等モデル", "重み付きモデル", "実験値", "95% 信頼区間", "実験 − 重み付き"];
    const rowsData = [head, ...CASES.map((c, i) => [
      names[i].replace("：", " "), pct(c.uniform_probability), pct(c.weighted_probability), pct(c.simulated_probability),
      `${pct(c.ci95_low)}〜${pct(c.ci95_high)}`, `${(c.diff_vs_weighted * 100 >= 0 ? "+" : "−")}${Math.abs(c.diff_vs_weighted * 100).toFixed(3)} pt`])];
    const ROW = 40, ty = A.y + chartH + T.space.m;
    s.table(rowsData, rect(A.x, ty, A.w, ROW * rowsData.length), { colW: [250, 150, 170, 140, 250, 208], rowH: ROW, size: T.type.caption, highlightCol: 3 });
    s.note(`※ 各 ${num(CASES[0].trials)} 回、シード 42（3 ケース共通）。ケースごとに別の乱数列でも同じ結論。A が最初に発見した条件付き`, A.x, ty + ROW * rowsData.length + T.space.s, A.w);
  }

  // ---- 14. 補助実験
  {
    const lo = SWEEP.reduce((a, r) => (r.simulated_probability < a.simulated_probability ? r : a));
    const hi = SWEEP.reduce((a, r) => (r.simulated_probability > a.simulated_probability ? r : a));
    const zmax = Math.max(...SWEEP.map((r) => Math.abs(r.z_vs_weighted)));
    const inCI = SWEEP.filter((r) => r.ci95_low <= r.weighted_probability && r.weighted_probability <= r.ci95_high).length;
    const s = deck.content({
      nav: 3, title: "24 通りの割り当てでも、実験値は Σw_i t_i の式と一致した",
      notes: [
        "補助実験: ケース2・3と同じ計算能力（A 20%, B 40%, C 20%, D 10%, E 10%）で、受信時刻 {1, 3, 5, 7} 秒を B〜E に割り当てる 4! = 24 通りすべてを、各 100 万回シミュレーションした。割り当てごとに、シード 42 から作った別のシードを使った（独立な 24 回の試行）。",
        `均等モデルは 24 通りとも ${pct(SWEEP[0].uniform_probability)}。実験値は ${pct(lo.simulated_probability)}（B=${lo.delay_B} s）〜${pct(hi.simulated_probability)}（B=${hi.delay_B} s, C=${hi.delay_C} s）。`,
        `重み付きモデルとの差は全 24 通りで |z| ≤ ${zmax.toFixed(2)}、重み付きモデルの値が実験値の 95% 信頼区間に入ったのは ${inCI} / 24 通り。`,
        `24 個の z の二乗和は ${SWEEP.reduce((a, r) => a + r.z_vs_weighted ** 2, 0).toFixed(1)}（自由度 24 のカイ二乗分布の平均は 24）。ばらつきは統計誤差の大きさと整合する。`,
        "これは、モデルと同じ仮定のもとで行ったシミュレーションによる数値的な確認であり、現実のネットワークでの検証ではない。",
        "ケース3（Σw_i t_i = 4.0 s）は最大ではない。最大は B = 7 s、C = 5 s の 4.2 s。",
      ],
    });
    const A = s.area;
    const TXT_W = 340;
    const cr = rect(A.x, A.y, A.w - TXT_W - T.gap.col2, A.h);
    s.text("縦軸：分岐確率", rect(cr.x, cr.y, 150, 22), { role: "caption", color: C.ink, bold: true, name: "yaxis" });
    oval(deck, s, cr.x + 190, cr.y + 11, 5.5, C.exp, "FFFFFF");
    s.text("実験値と 95% 信頼区間", rect(cr.x + 204, cr.y, 240, 22), { role: "caption", color: C.ink, name: "legend-exp" });
    const plot = rect(cr.x + 70, cr.y + 40, cr.w - 70 - 16, cr.h - 40 - 92);
    const xMin = 2.0, xMax = 4.4, yMin = 0.003, yMax = 0.0075;
    const X = (v) => plot.x + (plot.w * (v - xMin)) / (xMax - xMin);
    const Y = (v) => plot.y + plot.h * (1 - (v - yMin) / (yMax - yMin));
    [0.003, 0.004, 0.005, 0.006, 0.007].forEach((v) => {
      s.line(plot.x, Y(v), plot.x + plot.w, Y(v), { color: C.hair, w: 1, role: "grid" });
      s.text(`${(v * 100).toFixed(1)}%`, rect(cr.x, Y(v) - 11, 60, 22), { role: "caption", align: "right" });
    });
    [2.0, 2.5, 3.0, 3.5, 4.0].forEach((v) => s.text(v.toFixed(1), rect(X(v) - 24, plot.y + plot.h + 8, 48, 22), { role: "caption", align: "center" }));
    s.text("計算能力で重み付けした受信時刻 Σ w_i t_i [s]", rect(plot.x, plot.y + plot.h + 32, plot.w, 24), { role: "caption", align: "center", color: C.ink });
    s.note("※ 割り当てごとに別の乱数列。Σ w_i t_i が同じ割り当て（2〜4 通り）は同じ横位置に並ぶ", plot.x, plot.y + plot.h + 64, plot.w);
    s.line(plot.x, plot.y + plot.h, plot.x + plot.w, plot.y + plot.h, { color: C.line, w: 1 });
    // 均等モデル（破線）と重み付きモデル（実線）
    s.line(plot.x, Y(SWEEP[0].uniform_probability), plot.x + plot.w, Y(SWEEP[0].uniform_probability), { color: C.uniform, w: 3, dashed: true, role: "uniform" });
    const N = 24;
    for (let k = 0; k < N; k++) {
      const a = xMin + ((xMax - xMin) * k) / N, b = xMin + ((xMax - xMin) * (k + 1)) / N;
      const f = (x) => -Math.expm1(-x / 600);
      s.line(X(a), Y(f(a)), X(b), Y(f(b)), { color: C.model, w: 3.5, role: "curve" });
    }
    s.text("均等モデル（24 通りとも同じ）", rect(X(3.25), Y(SWEEP[0].uniform_probability) + 6, 300, 22), { role: "caption", color: C.muted, bold: true });
    s.text("重み付きモデル", rect(X(2.72), Y(-Math.expm1(-2.72 / 600)) + 10, 200, 22), { role: "caption", color: C.role.model.text, bold: true });
    SWEEP.forEach((r) => {
      s.line(X(r.weighted_delay), Y(r.ci95_low), X(r.weighted_delay), Y(r.ci95_high), { color: C.exp, w: 2, role: "ci" });
      oval(deck, s, X(r.weighted_delay), Y(r.simulated_probability), 5.5, C.exp, "FFFFFF");
    });
    // ケース2・3と同じ割り当ての点（この図は独立な乱数列の結果）
    const pick = (b, c, d, e) => SWEEP.find((r) => r.delay_B === b && r.delay_C === c && r.delay_D === d && r.delay_E === e);
    const c2 = pick(1, 3, 5, 7), c3 = pick(7, 3, 5, 1);
    s.text("ケース2と同じ", rect(X(c2.weighted_delay) + 12, Y(c2.simulated_probability) + 8, 140, 22), { role: "caption", color: C.ink, align: "left", bold: true });
    s.text("ケース3と同じ", rect(X(c3.weighted_delay) + 12, Y(c3.simulated_probability) + 8, 140, 22), { role: "caption", color: C.ink, align: "left", bold: true });
    // 右: 読み取ってほしいこと
    const rx = A.x + A.w - TXT_W;
    let y = A.y;
    y = s.label("条件", rx, y, TXT_W);
    s.text("計算能力はケース2・3と同じ\n受信時刻 1・3・5・7 秒を\nB〜E に割り当てる 24 通り", rect(rx, y, TXT_W, kit.textHeight(3, T.type.body)), { role: "body", lines: 3 });
    y += kit.textHeight(3, T.type.body) + T.space.xl;
    y = s.label("結果", rx, y, TXT_W);
    s.stat(`${(lo.simulated_probability * 100).toFixed(2)}〜${(hi.simulated_probability * 100).toFixed(2)}`, "%", "実験値の範囲（均等モデルは 0.53%）", rect(rx, y, TXT_W, 0), { size: 34, role: "primary", labelLines: 2 });
    y += Math.round(34 * PT * 1.2) + 6 + kit.textHeight(2, T.type.body) + T.space.l;
    s.text(`重み付きモデルの値は\n${inCI} / 24 通りで実験値の\n95% 信頼区間の内側`, rect(rx, y, TXT_W, kit.textHeight(3, T.type.body)), { role: "body", lines: 3 });

  }

  // ---- 15. 考察
  {
    const c1 = CASES[0], c2 = CASES[1], c3 = CASES[2];
    const bShare = c3.conflicts_by_miner.B / Object.values(c3.conflicts_by_miner).reduce((a, b) => a + b, 0);
    const s = deck.content({
      nav: 4, title: "この仮定のもとでは、分岐確率は重み付けした遅延で決まる",
      notes: [
        `仮説との関係: ケース2（${pct(c2.simulated_probability)}）は均等なケース1（${pct(c1.simulated_probability)}）より低く、ケース3（${pct(c3.simulated_probability)}）は高い。どちらの差も 95% 信頼区間が重ならないほど大きく、仮説 1・2 と一致した。`,
        `ケース3で生まれた競合ブロック ${num(Object.values(c3.conflicts_by_miner).reduce((a, b) => a + b, 0))} 個のうち、${num(c3.conflicts_by_miner.B)} 個（${(bShare * 100).toFixed(0)}%）は B が作った。Σw_i t_i = 4.0 s のうち、B の項 0.4 × 7 = 2.8 s が 7 割を占めることと対応する。`,
        "重み付きモデルの値は 3 ケースとも実験値の 95% 信頼区間に入った。ただし、理論とシミュレーションは同じ確率的な仮定（指数分布の採掘時間、固定の受信時刻、受信後すぐに切り替える）にもとづく。一致は、式の導出とコードの実装が正しいことの確認であり、現実のネットワークでモデルが正しいことの証明ではない。",
      ],
    });
    const A = s.area;
    const items = [
      ["仮説は、この条件のもとで支持された",
        `B が早い ${pct(c2.simulated_probability, 2)}、ケース1（均等）${pct(c1.simulated_probability, 2)}、B が遅い ${pct(c3.simulated_probability, 2)}。差は信頼区間より十分大きい`],
      ["ケース3の競合ブロックの約 7 割は B が作った",
        `競合ブロック ${num(Object.values(c3.conflicts_by_miner).reduce((a, b) => a + b, 0))} 個中 ${num(c3.conflicts_by_miner.B)} 個。B の項 0.4 × 7 = 2.8 s は Σw_i t_i の 7 割`],
      ["重み付きモデルは実験値を説明した。ただし現実での検証ではない",
        "理論と実験は同じ確率的な仮定にもとづくため、一致は導出と実装の確認にとどまる"],
    ];
    const RH = 34 + 6 + LINE1;
    let y = A.y;
    s.numbered(1, items[0][0], A.x, y, A.w, { desc: items[0][1] });
    y += RH + T.space.xl;
    s.numbered(2, items[1][0], A.x, y, A.w, { desc: items[1][1] });
    y += RH + T.space.m;
    // Σ w_i t_i の内訳（マイナーごとの w_i t_i）。B だけを色で示し、名前と値も書く
    const BAR_H = 34, LABEL_W = 120, X0 = A.x + 48 + LABEL_W, SCALE = 150;   // 1 s = 150 px
    [CASES[1], CASES[2]].forEach((c, k) => {
      const by = y + k * (BAR_H + T.space.s);
      s.text(k === 0 ? "ケース2" : "ケース3", rect(A.x + 48, by, LABEL_W - 8, BAR_H), { role: "caption", color: C.ink, bold: true, name: `barlabel#${k + 1}` });
      let x = X0;
      ["B", "C", "D", "E"].forEach((m) => {
        const v = c.shares[m] * c.delays[m], w = v * SCALE;
        const isB = m === "B";
        s.box(rect(x, by, w - 2, BAR_H), { fill: isB ? C.role.big.main : C.hair, radius: 0, role: isB ? "bar-b" : "bar-other" });
        if (w > 52) s.text(`${m} ${v.toFixed(1)}`, rect(x, by, w - 2, BAR_H), { role: "caption", color: isB ? "FFFFFF" : C.ink, bold: isB, align: "center", name: `barval#${k}${m}` });
        x += w;
      });
      s.text(`= ${c.weighted_delay.toFixed(1)} s`, rect(x + T.space.s, by, 120, BAR_H), { role: "caption", color: C.ink, bold: true, name: `bartotal#${k + 1}` });
    });
    y += 2 * BAR_H + T.space.s + T.space.xs;
    s.note("棒の長さ = w_i × t_i [s]。短い区間は値を省略した（ケース3の E は 0.1 s）", A.x + 48, y, A.w - 48);
    y += kit.textHeight(1, T.type.note) + T.space.xl;
    s.numbered(3, items[2][0], A.x, y, A.w, { desc: items[2][1] });
  }

  // ---- 16. 成立条件と均等モデルの限界
  {
    const s = deck.content({
      nav: 4, title: "均等モデルは対応を表せず、重み付きモデルも前提に依存する",
      notes: [
        "成立条件 1: 各マイナーの採掘はポアソン過程（成功確率が一定で独立な多数の試行）。難易度の調整や計算能力の変化は考えない。",
        "成立条件 2: 受信時刻 t_i は決まった値。現実のように受信時刻が確率的に揺らぐ場合は、exp の中ではなく外で期待値を取る必要があり、1 − E[exp(−λΣw_i t_i)] になる。Jensen の不等式から、平均した受信時刻を代入した値はこれ以上になる（今回の値の範囲では差は小さいと考えられるが、未検証）。",
        "成立条件 3: 受信したマイナーはすぐ新しいブロックの上で採掘する（選択的な採掘や、受け取ったブロックを無視する戦略は考えない）。",
        "成立条件 4: A が最初に発見したという条件付き。ネットワーク全体の長期的な分岐率は、発見者 k について P_k を確率 w_k で平均した Σ w_k P_k が必要で、そのためには発見者ごとの受信時刻が必要。",
        "均等モデルの限界: 人数で数えるので、計算能力と受信時刻の対応（ケース2と3の違い）を表せない。計算能力 0 のノード（採掘しない中継ノード）を数に加えるだけで値が変わる（テスト test_zero_share_miner_is_handled で確認）。",
      ],
    });
    const A = s.area;
    const [l, r] = kit.split(A, [1, 1], T.gap.col2 + 24);
    let y = s.label("重み付きモデルが成り立つ条件", l.x, l.y, l.w, { gap: T.space.m });
    const conds = [
      ["採掘はポアソン過程", "成功確率が一定で、互いに独立"],
      ["受信時刻 t_i は決まった値", "揺らぐ場合は期待値の取り方が変わる"],
      ["受信したらすぐ新しい親で採掘", "戦略的な行動は考えない"],
      ["A が最初に発見したという条件付き", "長期の分岐率は発見者についての平均が必要"],
    ];
    const RH = 34 + 6 + LINE1;
    conds.forEach(([h, d], i) => s.numbered(i + 1, h, l.x, y + i * (RH + T.space.m), l.w, { desc: d }));
    let yr = s.label("均等モデル（先行研究の仮定）の限界", r.x, r.y, r.w, { gap: T.space.m });
    const lims = [
      ["計算能力と受信時刻の対応を表せない", "ケース2と3を同じ 0.53% と予測した"],
      ["採掘しないノードを足すと値が変わる", "中継だけのノードも人数に入るため"],
    ];
    lims.forEach(([h, d], i) => s.numbered(i + 1, h, r.x, yr + i * (RH + T.space.m), r.w, { desc: d }));
    yr += 2 * (RH + T.space.m) + T.space.m;
    s.text("1.78% は、実測の伝播時間から計算した予測値。\n本研究の結果は、その値の正否を判断しない", rect(r.x, yr, r.w, kit.textHeight(2, T.type.caption)), { role: "caption", lines: 2 });
  }

  // ---- 17. 研究の限界と今後の課題
  {
    const s = deck.content({
      nav: 4, title: "今回は仮想条件の予備実験で、現実への適用は未検証である",
      notes: [
        "限界1: 5 マイナー・占有率・受信時刻はすべて仮想条件。現実の計算能力の分布や伝播時間の観測データは使っていない。",
        "限界2: 分岐後のチェーン選択、孤立ブロック率、難易度調整は扱っていない。",
        "限界3: 実測の分岐率とは比べていない。先行研究の 1.69% は実際のネットワーク（伝播時間の平均 12.6 s など）での値で、本研究の仮想条件とは比べられない。",
        "このほか、A が発見者という条件付きであること（p16 の④）、理論と実験が同じ仮定にもとづくこと（p15 の③）も限界である。",
        "今後の課題3: 全員の受信時刻を Δ0 とし、発見者 k について w_k で平均した Σ w_k P_k は、Barucca らの arXiv 版の式(6)と同じ形になる（確認済み）。残っている作業は、出版版での式の確認と、受信時刻がマイナーごとに異なる場合の比較。",
        "関連研究: Barucca, Campajola & Xu (PNAS Nexus, 2026) は、計算能力が異なるマイナーの分岐率を解析的に扱っている（同じ伝播時間 Δ0 を全員に与えるモデル）。本研究の式で全員の受信時刻を Δ0 とし、発見者について w_k で平均すると、その論文の式(6)と同じ形になることを確認した（arXiv 版で確認）。同様の考え方は既存研究にあり、新規のモデルとは主張しない。",
      ],
    });
    const A = s.area;
    const [l, r] = kit.split(A, [1, 1], T.gap.col2 + 24);
    let y = s.label("今回の限界", l.x, l.y, l.w, { gap: T.space.m });
    const lims = [
      ["条件はすべて仮想の値", "占有率・受信時刻などは観測値ではない"],
      ["分岐後のチェーン選択は扱わない", "孤立ブロック率・難易度調整も対象外"],
      ["実測の分岐率とは比べていない", "先行研究の 1.69% とは条件が異なる"],
    ];
    const RH = 34 + 6 + LINE1;
    lims.forEach(([h, d], i) => s.numbered(i + 1, h, l.x, y + i * (RH + T.space.m), l.w, { desc: d }));
    let yr = s.label("今後の課題", r.x, r.y, r.w, { gap: T.space.m });
    const next = [
      ["発見者についての平均", "Σ w_k P_k（P_k：k が発見者のとき）"],
      ["受信時刻を確率分布にする", "観測された伝播時間の分布を使う"],
      ["Barucca ら（arXiv 版）と比べる", "受信時刻が異なる場合への拡張を整理"],
      ["実測の分岐率と比べる方法を調べる", "必要なデータの入手方法を確認する"],
    ];
    next.forEach(([h, d], i) => s.numbered(i + 1, h, r.x, yr + i * (RH + T.space.m), r.w, { desc: d }));
    s.note("※ 計算能力で重み付けする考え方は既存研究（Barucca ら 2026 など）にもある。本研究は新規のモデルを主張せず、\n先行研究の「計算能力は均等」という仮定を変えた数値実験と、モデルの適用範囲の検討として位置づける", A.x, A.y + A.h - kit.textHeight(2, T.type.note), A.w, { lines: 2 });
  }

  // ---- 18. 参考文献
  {
    const s = deck.content({
      nav: null, title: "参考文献",
      notes: ["発表に使ったデザインの方針: Flow Design（ISSEI51/flow-design、コミット 337a53a）。資料の内容の出典ではないため参考文献には含めない。"],
    });
    const A = s.area;
    const refs = [
      ["[1]", "G. Wood, “Ethereum: A Secure Decentralised Generalised Transaction Ledger,”\nBerlin version 934279c, 2022-04-07.",
        "Sec. 4.3.4 式(55)（p.7）、Sec. 11.5 式(187)（p.16）を参照"],
      ["[2]", "C. Decker and R. Wattenhofer, “Information Propagation in the Bitcoin Network,” IEEE P2P 2013. DOI: 10.1109/P2P.2013.6688704",
        "Sec. III-B, IV（式(1)〜(3)、p.5–8、著者版 PDF のページ）"],
      ["[3]", "M. Alharby and A. van Moorsel, “BlockSim: An Extensible Simulation Tool for Blockchain Systems,” Front. Blockchain 3:28, 2020.",
        "コード github.com/maher243/BlockSim（コミット 603361d）。モデルのみ参考、コードは転用していない"],
      ["[4]", "P. Barucca, C. Campajola and J. Xu, “How the interplay between power concentration, competition, and propagation affects the resource efficiency of distributed ledgers,” PNAS Nexus 5(5), pgag135, 2026.",
        "DOI: 10.1093/pnasnexus/pgag135。数式は arXiv:2411.10249v1 で確認"],
    ];
    let y = A.y;
    const L2 = kit.textHeight(2, T.type.caption);
    refs.forEach(([no, text, sub], i) => {
      s.text(no, rect(A.x, y, 44, CAP1), { role: "caption", bold: true, color: C.ink, name: `refno#${i + 1}` });
      s.text(text, rect(A.x + 52, y, A.w - 52, L2), { role: "caption", size: T.type.caption, color: C.ink, lines: 2, name: `ref#${i + 1}` });
      s.text(sub, rect(A.x + 52, y + L2 + 2, A.w - 52, CAP1), { role: "caption", name: `refsub#${i + 1}` });
      y += L2 + 2 + CAP1 + T.space.l;
    });
    s.text("コード・データ: experiments/fork_probability.py、data/results/fork_probability_*.csv / .json（本研究のリポジトリ）", rect(A.x, y + T.space.s, A.w, CAP1), { role: "caption" });
  }

  // ---- 19. 付録A 数式の出典
  {
    const s = deck.content({
      nav: null, title: "付録A　数式の出典の分類",
      notes: ["詳細は docs/fork-model-traceability.md（数式・コード・実験条件・出典の対応表）。"],
    });
    const A = s.area;
    const rowsData = [
      ["数式", "分類", "出典・根拠"],
      ["n ≦ 2^256 / H_d", KIND.ref, "YP Sec. 11.5 式(187)、Sec. 4.3.4 式(55)"],
      ["p ≈ 1 / H_d", KIND.derived, "n が一様分布という仮定から"],
      ["λ = hp、T = 1/λ", KIND.std, "ベルヌーイ試行のポアソン近似"],
      ["λ_i = λw_i、w_i = h_i/h", KIND.derived, "λ をマイナーごとに適用（w_i は定義）"],
      ["P(X_i ≦ t) = 1 − e^(−λ_i t)", KIND.std, "指数分布の分布関数"],
      ["Pr[F ≧ 1] = 1 − (1 − P_b)^∫(1−f)dt", KIND.ref, "Decker & Wattenhofer 式(2), Sec. IV-B"],
      ["1 − exp[−λ∫(1 − f)dt]", KIND.derived, "式(2)の連続時間の表現"],
      ["w_i = h_i/h、f_w(t) = Σ w_i I_i(t)", KIND.def, "本研究で定義した量"],
      ["1 − exp(−λ Σ w_i t_i)", KIND.derived, "f_w を代入して積分（p.10）"],
      ["Wilson の 95% 信頼区間、z 値", KIND.std, "二項分布の割合の推定"],
    ];
    s.table(rowsData, rect(A.x, A.y, A.w, 46 * rowsData.length), { colW: [520, 200, 448], rowH: 46, size: T.type.caption });
  }

  // ---- 20. 付録B BlockSim との対応
  {
    const s = deck.content({
      nav: null, title: "付録B　BlockSim との対応",
      notes: [
        "BlockSim のリポジトリ（maher243/BlockSim、コミット 603361d、2022-03-26）には LICENSE ファイルがなく、GitHub の API でもライセンスは null（2026-11-30 確認）。そのためコードは転用していない。",
        "BlockSim の論文（Sec. 5.1）は、採掘をベルヌーイ試行とみなし、その連続極限のポアソン過程として、ブロック間の時間を指数分布で表すと説明している。",
        "違い: BlockSim は伝播遅延を指数分布の乱数（平均 Bdelay）で与え、分岐の解決（最長チェーン）まで扱う。本研究は受信時刻を固定値で与え、競合ブロックの発生だけを数える。",
      ],
    });
    const A = s.area;
    const rowsData = [
      ["BlockSim のコード", "処理", "本研究での扱い"],
      ["Bitcoin/Consensus.py  Protocol（13–17 行）", "採掘時間を Exp(占有率/Binterval) から生成", "同じ考え方：X_i ~ Exp(λ w_i)"],
      ["Bitcoin/BlockCommit.py  generate_next_block（70–73 行）", "hashPower > 0 のときだけ採掘を予定", "計算能力 0 は乱数を生成しない"],
      ["Bitcoin/BlockCommit.py  receive_block（43–67 行）", "受信したら新しいブロックの上で採掘し直す", "t_i 以降は競合ブロックを作らない"],
      ["Network.py  block_prop_delay（7–8 行）", "遅延を指数分布（平均 Bdelay）で生成", "違い：受信時刻は固定値で与える"],
      ["Bitcoin/Consensus.py  fork_resolution（23–50 行）", "最長チェーンで分岐を解決", "違い：分岐の解決は扱わない"],
    ];
    s.table(rowsData, rect(A.x, A.y, A.w, 64 * rowsData.length), { colW: [440, 380, 348], rowH: 64, size: T.type.caption, cellLines: 2 });
    s.note("パスは Models/ 以下。リポジトリに LICENSE がない（2026-11-30 確認）ため、コードは転用していない", A.x, A.y + 64 * rowsData.length + T.space.m, A.w);
  }

  await deck.save(OUT);
})();
