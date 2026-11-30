// 12月1日発表版（9ページ）の資料を生成する。使い方: node src/build_1201.js <出力.pptx>（通常は just ci-1201）
//
// 完全版（20ページ、src/build.js）とは別の資料。研究課題・仮説・検証方法までを扱い、
// 数理モデルの詳細・実装・実験結果は扱わない（今後の報告用に完全版に残す）。設計は src/plan_1201.md。
//
// - 座標・寸法は px（1280 x 720）。値は tokens.js と、このファイル冒頭の定数だけで決める。
// - 3ケースの条件（占有率・受信時刻）は data/results/fork_probability_summary.json の条件の欄から読む。
//   実験結果（分岐確率・信頼区間など）はこの資料では使わない。
// - 図は完全版と別のフォルダに書き出す（drawio/12月1日版/）。figkit は書き出したフォルダの中で、
//   今回の一覧にない図を古い図として削除するため、同じフォルダに書き出すと完全版の図が消える。
const fs = require("fs");
const path = require("path");
const T = require("./tokens");
const kit = require("./kit/deckkit");
const figkit = require("./kit/figkit");

const OUT = process.argv[2] || "out/12月1日発表版/deck.pptx";
const ROOT = path.join(__dirname, "..");
const REPO = path.join(ROOT, "..", "..");
const { rect, cols, px } = kit;

// ---------------------------------------------------------------- データ（条件だけを使う）
const R = JSON.parse(fs.readFileSync(path.join(REPO, "data/results/fork_probability_summary.json"), "utf8"));
const CONDITIONS = R.cases.map((c) => ({ key: c.case, shares: c.shares, delays: c.delays, mean: c.mean_delay_all }));
const EQ = JSON.parse(fs.readFileSync(path.join(ROOT, "assets/eq/sizes.json"), "utf8"));

// ---------------------------------------------------------------- 共通の定数
const C = T.color;
const PT = kit.PT2PX;
const LINE1 = kit.textHeight(1, T.type.body);
const LINE2 = kit.textHeight(2, T.type.body);
const CAP1 = Math.ceil(T.type.caption * PT * 1.45);
const NAV = ["背景", "先行研究", "研究課題", "検証方法"];
const MINERS = ["A", "B", "C", "D", "E"];
const MINER_FILL = { A: C.role.finder.main, B: C.role.big.main, C: C.role.other.main, D: C.role.other.main, E: C.role.other.main };
const NUM_H = 34;                                   // 番号の丸の高さ（deckkit の S.numbered と同じ）

// ---------------------------------------------------------------- 部品
function eq(S, name, x, y, scale = 1) {
  // 数式の画像は 3 倍の解像度（288 dpi 相当）で書き出してあるので、1.2 倍に拡大しても 240 dpi ある
  const e = EQ[name], w = e.w * scale, h = e.h * scale;
  S.image(path.join(ROOT, "assets/eq", `${name}.png`), rect(x, y, w, h), { role: "equation", alt: name });
  return rect(x, y, w, h);
}

/** 未受信の割合（人数）の階段グラフ。完全版の p5 と同じ描き方 */
function stepChart(S, r, miners) {
  const tMax = 8;
  const plot = rect(r.x + 56, r.y + 8, r.w - 56, r.h - 8 - 44);
  const X = (t) => plot.x + (plot.w * t) / tMax;
  const Y = (v) => plot.y + plot.h * (1 - v);
  [0, 0.5, 1].forEach((v) => {
    S.line(plot.x, Y(v), plot.x + plot.w, Y(v), { color: C.hair, w: 1 });
    S.text(v === 0.5 ? "0.5" : String(v), rect(r.x, Y(v) - 12, 48, 24), { role: "caption", align: "right" });
  });
  [0, 1, 3, 5, 7].forEach((t) => S.text(String(t), rect(X(t) - 20, plot.y + plot.h + 6, 40, 22), { role: "caption", align: "center" }));
  S.text("ブロック発見からの時間 t [s]", rect(plot.x, plot.y + plot.h + 26, plot.w, 22), { role: "caption", align: "center" });
  const ts = [...new Set([0, ...miners.map((m) => m.delay)])].sort((a, b) => a - b);
  const g = (t) => miners.filter((m) => t < m.delay).length / miners.length;
  for (let k = 0; k < ts.length - 1; k++) {
    const v = g(ts[k]);
    if (v > 0) S.box(rect(X(ts[k]), Y(v), X(ts[k + 1]) - X(ts[k]), Y(0) - Y(v)), { fill: C.surface, radius: 0, role: "area" });
  }
  for (let k = 0; k < ts.length - 1; k++) {
    const v = g(ts[k]), next = g(ts[k + 1]);
    S.line(X(ts[k]), Y(v), X(ts[k + 1]), Y(v), { color: C.uniform, w: 3, dashed: true, role: "step" });
    S.line(X(ts[k + 1]), Y(v), X(ts[k + 1]), Y(next), { color: C.uniform, w: 3, dashed: true, role: "step" });
  }
  S.line(plot.x, plot.y + plot.h, plot.x + plot.w, plot.y + plot.h, { color: C.line, w: 1 });
  return { plot, X, Y };
}

// ---------------------------------------------------------------- 図解（draw.io）。完全版と同じ図を、別の名前で書き出す
function figPath() {
  const W = 1168, H = 150, GAP = 24;
  const f = figkit.figure({ name: "12月1日_P2_これまでの研究", w: W, h: H, tokens: T,
    alt: "Yellow Paper の学習、PoW の実装、実験1と実験2を経て、今回の通信遅延と分岐の研究に進んだ流れ。" });
  const boxes = cols(rect(0, 0, W, H), 4, GAP);
  const items = [
    ["Yellow Paper の学習", "PoW の条件と difficulty"],
    ["PoW の実装", "SHA-256・先頭の 0"],
    ["実験1・実験2", "幾何分布・改ざん検出"],
    ["今回：分岐の研究", "複数のマイナーと通信遅延"],
  ];
  const sub = Math.round(T.type.caption * PT);
  const ids = items.map(([t, s], i) => (i === 3
    ? f.solid(t, boxes[i], "neutral", { sub: s, subSize: sub })
    : f.node(t, boxes[i], "neutral", { sub: s, subSize: sub, subColor: C.muted })));
  for (let i = 0; i < 3; i++) f.arrow(ids[i], ids[i + 1], { exit: [1, 0.5], entry: [0, 0.5] });
  return f;
}

function figFork() {
  const W = 1168, H = 330;
  const f = figkit.figure({ name: "12月1日_P3_分岐の仕組み", w: W, h: H, tokens: T,
    alt: "時刻0にマイナーAがブロックXを発見する。マイナーCはXを受信する時刻t_Cまで古い親の上で採掘を続け、その間に競合ブロックYを発見する。同じ親ブロックから2つの子ブロックができる。" });
  const body = Math.round(T.type.body * PT), cap = Math.round(T.type.caption * PT);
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

// ---------------------------------------------------------------- 図（スライドの図形。PowerPoint 上で編集できる）
/**
 * 計算能力の帯（p6）。全体の幅を計算能力の占有率で分け、未受信のマイナーだけを色で塗る。
 * shares: { A: 0.2, ... }、pending: 未受信のマイナーの名前
 */
function shareBar(S, x, y, w, h, shares, pending) {
  let cx0 = x;
  for (const m of MINERS) {
    const sw = w * shares[m];
    const isPending = m === pending;
    S.box(rect(cx0, y, sw - 3, h), { fill: isPending ? C.role.big.main : C.surface, radius: 0, role: isPending ? "bar-pending" : "bar-received" });
    S.text(`${m} ${Math.round(shares[m] * 100)}%`, rect(cx0, y, sw - 3, h), { role: "caption", align: "center", color: isPending ? "FFFFFF" : C.ink, bold: isPending, name: `sharelabel#${m}${Math.round(y)}` });
    cx0 += sw;
  }
}

/**
 * 受信までの帯（p7）。マイナーごとに、長さ = 受信までの時間、太さ = 計算能力の占有率 の帯を描く。
 * 帯の面積が「古い親の上で採掘を続ける計算能力 × 時間」に当たる（式は使わずに図で示す）。
 */
function pendingBands(S, r, cond, opt) {
  const LABEL_W = 56, ROW = opt.row, MAX_T = 7, SCALE = (r.w - LABEL_W - 64) / MAX_T, THICK = opt.thick;
  MINERS.forEach((m, i) => {
    const cy0 = r.y + i * ROW + ROW / 2;
    S.text(m, rect(r.x, cy0 - 12, LABEL_W - 8, 24), { role: "caption", color: m === "A" ? C.role.finder.main : C.ink, bold: m === "B" || m === "A", align: "right", name: `bandlabel#${opt.tag}${m}` });
    const t = cond.delays[m], h = THICK * cond.shares[m];
    if (t > 0) S.box(rect(r.x + LABEL_W, cy0 - h / 2, SCALE * t, h), { fill: MINER_FILL[m], radius: 0, role: m === "B" ? "band-b" : "band-other" });
    S.text(`${t} s`, rect(r.x + LABEL_W + SCALE * t + 8, cy0 - 12, 60, 24), { role: "caption", name: `bandvalue#${opt.tag}${m}` });
  });
  const axisY = r.y + MINERS.length * ROW + 4;
  S.line(r.x + LABEL_W, axisY, r.x + LABEL_W + SCALE * MAX_T, axisY, { color: C.line, w: 1 });
  return axisY;
}

// ---------------------------------------------------------------- スライド
(async () => {
  const figs = { path: figPath(), fork: figFork() };
  figkit.exportAll(path.join(ROOT, "drawio", "12月1日版", "図解_12月1日版.drawio"), Object.values(figs), { guides: !!process.env.PD_GUIDES });

  const deck = kit.createDeck({ tokens: T, title: "PoW型ブロックチェーンにおける通信遅延と計算能力の偏りがチェーン分岐に与える影響（12月1日発表版）", nav: NAV });

  // ---- 1. 表紙
  deck.cover({
    title: "PoW型ブロックチェーンにおける\n通信遅延と計算能力の偏りが\nチェーン分岐に与える影響",
    subtitle: "卒業研究 進捗報告：研究課題と検証方法",
    date: "2026年12月1日",
  });

  // ---- 2. これまでの研究
  {
    const s = deck.content({
      nav: 0, title: "PoW を実装し、採掘が確率的に起きることを確かめた",
      notes: [
        "Yellow Paper（Berlin 版）で PoW の条件を学び、ハッシュの先頭の 0 の個数を difficulty とする簡易な PoW を実装した。",
        "実験1: difficulty 3 で 2000 回採掘し、平均試行回数 4,239.8 回（理論値 4,096 回）。試行回数は幾何分布に従った。実験2: 改ざんの検出。",
        "1 台の計算機では分岐が起きないため、今回は複数のマイナーと通信遅延を扱う。",
      ],
    });
    const A = s.area;
    s.figure(figs.path, A.x, A.y);
    let y = A.y + figs.path.h + T.space.xxl;
    y = s.label("前回までに分かったこと", A.x, y, A.w, { gap: T.space.m });
    const ROW = NUM_H + 6 + LINE1;
    const items = [
      ["採掘の試行回数は幾何分布に従う", "difficulty 3 で 2000 回：平均 4,239.8 回（理論値 4,096 回）"],
      ["採掘には「途中までの進み具合」がない", "何回失敗しても、次に成功するまでの見込みは変わらない"],
      ["1 台の計算機では分岐が起きない", "分岐を調べるには、複数のマイナーと通信遅延が必要"],
    ];
    items.forEach(([h, d], i) => s.numbered(i + 1, h, A.x, y + i * (ROW + T.space.m), A.w, { desc: d }));
  }

  // ---- 3. 分岐とは
  {
    const s = deck.content({
      nav: 0, title: "受信が遅れる間に別のマイナーが採掘すると、分岐が起きる",
      notes: [
        "マイナーは、ブロックを採掘する参加者。A がブロック X を見つけても、X がほかのマイナーに届くまでには通信遅延がある。",
        "C は X を受信するまで X を知らないので、古い親ブロックの上で採掘を続ける。その間に C が成功すると、同じ親を持つブロックが 2 つになる。これが分岐。",
        "本研究が扱うのは、競合ブロックが生まれるかどうかまで。どちらの枝が残るかは扱わない。",
      ],
    });
    const A = s.area;
    s.figure(figs.fork, A.x, A.y);
    let y = A.y + figs.fork.h + T.space.xl;
    s.text("通信遅延が長いほど、古い親の上で採掘が続く時間が長くなり、分岐が起きやすい", rect(A.x, y, A.w, LINE1), { role: "body", bold: true });
    y += LINE1 + T.space.m;
    s.text("用語　マイナー：ブロックを採掘する参加者　分岐：同じ親ブロックから複数のブロックができること", rect(A.x, y, A.w, CAP1), { role: "caption" });
  }

  // ---- 4. 先行研究
  {
    const s = deck.content({
      nav: 1, title: "Decker らは分岐率 1.69% を観測し、1.78% と予測した",
      notes: [
        "Decker & Wattenhofer (2013), Information Propagation in the Bitcoin Network（IEEE P2P 2013）。Bitcoin の分岐の主な原因が通信遅延だという推測を検証した。",
        "観測: 計測用のノードで多数のノードに接続し、ブロックを受け取ったという通知の時刻を記録（Sec. III-B）。高さ 180,000 から 10,000 ブロックの間に 169 回の分岐、分岐率 1.69%（Sec. IV-A, p.6）。",
        "予測: 観測した伝播時間を次のページの式(2)に代入して 1.78%（式(3), Sec. IV-C, p.8）。",
        "どちらも先行研究の値で、本研究の実験結果ではない。",
      ],
    });
    const A = s.area;
    const [left, right] = kit.split(A, [1, 1], T.gap.col2);
    let y = s.label("観測：実際の Bitcoin ネットワーク", left.x, left.y, left.w);
    const st1 = s.stat("1.69", "%", "10,000 ブロック中 169 回の分岐", rect(left.x, y, left.w, 0));
    y += st1 + T.space.xl;
    ["計測用ノードで多数のノードに接続", "ブロック受信の通知の時刻を記録", "受信までの時間：中央値 6.5 s、平均 12.6 s"]
      .forEach((t, i) => s.text(`・${t}`, rect(left.x, y + i * (LINE1 + T.space.s), left.w, LINE1), { role: "body", name: `obs#${i + 1}` }));
    let yr = s.label("予測：通信遅延から計算した値", right.x, right.y, right.w);
    const st2 = s.stat("1.78", "%", "原論文の式(3)", rect(right.x, yr, right.w, 0), { color: C.uniform });
    yr += st2 + T.space.xl;
    ["観測したブロック間隔（633.68 s）と伝播時間を", "次のページの式(2)に代入して計算した値", "観測値との差は 0.09 ポイント（相対 約 5%）"]
      .forEach((t, i) => s.text(t, rect(right.x, yr + i * (LINE1 + T.space.s), right.w, LINE1), { role: "body", name: `pred#${i + 1}` }));
    const chipY = yr + 3 * (LINE1 + T.space.s) + T.space.xl;
    s.chip("どちらも先行研究の値であり、本研究の実験結果ではない", A.x, chipY, { size: T.type.body, fill: C.surface, color: C.ink, h: 36, padX: 16 });
    const noteY = A.y + A.h - kit.textHeight(1, T.type.note);
    s.note("出典: Decker & Wattenhofer (2013) Sec. III-B, IV-A, IV-C（著者版 PDF p.4–8）", A.x, noteY, A.w);
  }

  // ---- 5. 先行研究の数理モデル
  {
    const s = deck.content({
      nav: 1, title: "先行研究は「未受信の割合」から分岐確率を求めた",
      notes: [
        "原論文の式(2)（Sec. IV-B, p.7）。左辺は、ブロックが伝わっている間に競合ブロックが 1 つ以上生まれる確率（分岐確率）。",
        "P_b は 1 秒間にネットワーク全体でブロックが見つかる確率で、式(1)では約 1/600（平均 10 分に 1 ブロック）。",
        "f(t) は時刻 t にブロックを受信済みのノードの割合。1 − f(t) は未受信の割合。未受信のノードだけが古い親の上で採掘を続けるので、競合ブロックを作れる。",
        "∫(1 − f(t))dt は、右のグラフの網掛けの面積。未受信の割合が大きく、長く続くほど、分岐しやすい。",
        "式の導出は今回は扱わない（次回以降に報告）。",
      ],
    });
    const A = s.area;
    const e1 = eq(s, "decker2", A.x, A.y, 1.2);
    s.chip("文献の式", e1.x + e1.w + T.space.l, A.y + (e1.h - 22) / 2, { size: T.type.note, fill: C.surface, color: C.muted, h: 22 });
    const SRC_H = kit.textHeight(2, T.type.caption) + 4;
    s.text("Decker & Wattenhofer 式(2)\nSec. IV-B, p.7", rect(e1.x + e1.w + T.space.l + 104, A.y + (e1.h - SRC_H) / 2, A.x + A.w - (e1.x + e1.w + T.space.l + 104), SRC_H), { role: "caption", lines: 2 });
    let y = e1.y + e1.h + T.space.m;
    s.text("この式が求めるもの：ブロックが伝わる間に、競合ブロックが 1 つ以上生まれる確率（分岐確率）", rect(A.x, y, A.w, LINE1), { role: "body", bold: true });
    y += LINE1 + T.space.xl;
    const [l, r] = kit.split(rect(A.x, y, A.w, A.y + A.h - y), [6, 5], T.gap.col2);
    const defs = [
      ["F", "伝播中に見つかる競合ブロックの数"],
      ["P_b", "1 秒間の発見確率（全体、約 1/600）"],
      ["f(t)", "時刻 t に受信済みのノードの割合"],
      ["∫(1 − f)dt", "未受信の割合の時間の合計（面積）"],
    ];
    const SYM_W = 150, ROW = LINE1 + T.space.m;
    defs.forEach(([sym, d], i) => {
      s.text(sym, rect(l.x, l.y + i * ROW, SYM_W, LINE1), { role: "body", bold: true, name: `sym#${i + 1}` });
      s.text(d, rect(l.x + SYM_W, l.y + i * ROW, l.w - SYM_W, LINE1), { role: "body", name: `def#${i + 1}` });
    });
    s.text("競合ブロックを作れるのは未受信のノードだけ", rect(l.x, l.y + 4 * ROW + T.space.s, l.w, LINE1), { role: "body", bold: true, name: "idea" });
    s.text("未受信の割合 1 − f(t)（0, 1, 3, 5, 7 s で受信する例）", rect(r.x, r.y, r.w, CAP1), { role: "caption" });
    const c1 = CONDITIONS[0];
    const g = stepChart(s, rect(r.x, r.y + CAP1 + T.space.s, r.w, r.h - CAP1 - T.space.s), MINERS.map((m) => ({ share: c1.shares[m], delay: c1.delays[m] })));
    s.text("面積が大きいほど分岐しやすい", rect(g.X(0.25), g.Y(0.1) - 13, 300, 26), { role: "caption", color: C.ink, bold: true });
  }

  // ---- 6. 先行研究の仮定と研究課題（最も重要なページ）
  {
    const s = deck.content({
      nav: 2, title: "先行研究は「計算能力は全ノードに均等」と仮定している",
      notes: [
        "式(2)の直後に、著者自身が『この最後の段階は、ブロックを見つける確率が全ノードに一様に分布するという単純化した仮定を必要とする』と書いている（Sec. IV-B, p.7）。",
        "また、予測（1.78%）が観測（1.69%）より少し大きい理由の候補として、この仮定を挙げている（Sec. IV-C, p.8。原文は possibly で、推測の表現）。",
        "なぜ仮定が必要か: 式(2)は未受信の『人数』の割合を使う。競合ブロックの生まれやすさを決めるのは、未受信のマイナーが持つ『計算能力』。全員の計算能力が同じときだけ、2 つは一致する。",
        "下の図: 5 人のうち B だけが未受信のとき、人数ではどちらも 1/5 だが、未受信の計算能力は 20% と 40% で違う。",
        "そこで、計算能力が均等でない場合にも先行研究のモデルを使えるのか、という疑問を持った。",
      ],
    });
    const A = s.area;
    let y = s.label("原論文の仮定（Sec. IV-B, p.7。式(2)の直後）", A.x, A.y, A.w);
    const QL = kit.textHeight(2, T.type.body);
    s.text("“Notice that this last step requires the simplifying assumption that the probability of node finding a block is distributed uniformly at random among all nodes.”", rect(A.x, y, A.w, QL), { role: "body", lines: 2, name: "quote" });
    y += QL + T.space.xs;
    s.text("（要旨）式(2)は、ブロックを見つける確率が全ノードに一様という単純化した仮定を必要とする", rect(A.x, y, A.w, LINE1), { role: "body", name: "translation" });
    y += LINE1 + T.space.xs;
    s.text("著者も、予測が観測より少し大きい理由の候補として、この仮定を挙げている（Sec. IV-C, p.8）", rect(A.x, y, A.w, CAP1), { role: "caption", name: "author-note" });
    y += CAP1 + T.space.xl;
    // 人数と計算能力の比較図
    const LABEL_W = 200, RES_W = 200, BAR_W = A.w - LABEL_W - RES_W - T.space.l, BAR_H = 36, GAP = T.space.m;
    s.text("例：5 人のうち B だけが、まだブロックを受信していないとき（人数ではどちらも 1/5 が未受信）", rect(A.x, y, A.w, CAP1), { role: "caption", color: C.ink, bold: true });
    y += CAP1 + T.space.s;
    const rows = [
      ["計算能力が均等", CONDITIONS[0].shares, "20%"],
      ["計算能力に偏り", CONDITIONS[1].shares, "40%"],
    ];
    s.text("未受信の計算能力", rect(A.x + LABEL_W + BAR_W + T.space.l, y - CAP1 - T.space.s, RES_W, CAP1), { role: "caption", color: C.ink, bold: true, name: "rescol" });
    rows.forEach(([label, shares, result], i) => {
      const by = y + i * (BAR_H + GAP);
      s.text(label, rect(A.x, by, LABEL_W - 16, BAR_H), { role: "body", name: `rowlabel#${i + 1}` });
      shareBar(s, A.x + LABEL_W, by, BAR_W, BAR_H, shares, "B");
      s.text(result, rect(A.x + LABEL_W + BAR_W + T.space.l, by, RES_W, BAR_H), { role: "body", bold: true, name: `rowresult#${i + 1}`, color: i === 1 ? C.role.big.main : C.ink });
    });
    y += 2 * BAR_H + GAP + T.space.m;
    s.text("式(2)は人数の割合で数えるため、この 2 つを同じ「1/5 が未受信」として扱う", rect(A.x, y, A.w, LINE1), { role: "body", bold: true, name: "logic" });
    y += LINE1 + T.space.l;
    const LEAD = kit.textHeight(1, T.type.lead);
    s.text("疑問", rect(A.x, y, 100, LEAD), { role: "lead", color: C.muted });
    s.text("計算能力が均等でないとき、先行研究のモデルは使えるのか", rect(A.x + 100, y, A.w - 100, LEAD), { role: "lead" });
  }

  // ---- 7. 研究課題と仮説
  {
    const c2 = CONDITIONS[1], c3 = CONDITIONS[2];
    const s = deck.content({
      nav: 2, title: "大きいマイナーの受信が遅いほど、分岐しやすいと予想した",
      notes: [
        "研究課題: 平均通信遅延が同じでも、マイナーの計算能力の分布と受信時刻の関係によって、分岐発生確率は変化するのか。",
        "図の帯: 長さはブロックを受信するまでの時間、太さは計算能力の占有率。帯の面積は『古い親の上で採掘を続ける計算能力 × 時間』に当たる。",
        "左: 計算能力の大きい B（40%）が 1 秒で受信する。太い帯が短いので、競合ブロックは生まれにくいと予想した。右: B が 7 秒で受信する。太い帯が長いので、生まれやすいと予想した。",
        "どちらも、受信時刻の集合（0, 1, 3, 5, 7 秒）と平均（3.2 秒）は同じ。違いは、どのマイナーが早く受信するかだけ。",
        "比較の基準は、計算能力が均等な場合（先行研究の仮定）。この予想は、シミュレーションの前に立てたもの。",
      ],
    });
    const A = s.area;
    let y = s.label("研究課題", A.x, A.y, A.w, { gap: T.space.s });
    s.text("平均通信遅延が同じでも、マイナーの計算能力の分布と受信時刻の関係によって、\n分岐発生確率は変化するのか", rect(A.x, y, A.w, LINE2), { role: "body", bold: true, lines: 2 });
    y += LINE2 + T.space.s;
    s.text("図の帯：長さ＝ブロックを受信するまでの時間、太さ＝計算能力の占有率（B 40%、A・C 20%、D・E 10%）", rect(A.x, y, A.w, CAP1), { role: "caption", color: C.ink, name: "legend" });
    y += CAP1 + T.space.l;
    const [l, r] = kit.split(rect(A.x, y, A.w, A.y + A.h - y), [1, 1], T.gap.col2 + 24);
    const ROW = 34, THICK = 60;
    const panels = [
      [l, c2, "仮説1：B が早く受信すると", "均等な場合より分岐確率は下がる", "大きい計算能力が古い親で採掘する時間が短い"],
      [r, c3, "仮説2：B が遅く受信すると", "均等な場合より分岐確率は上がる", "大きい計算能力が古い親で採掘する時間が長い"],
    ];
    panels.forEach(([p, cond, head, verdict, reason], i) => {
      s.text(head, rect(p.x, p.y, p.w, kit.textHeight(1, T.type.heading)), { role: "heading", name: `panelhead#${i + 1}` });
      s.text(verdict, rect(p.x, p.y + 32, p.w, kit.textHeight(1, T.type.heading)), { role: "heading", name: `panelverdict#${i + 1}` });
      const top = p.y + 32 + 40 + T.space.s;
      const axisY = pendingBands(s, rect(p.x, top, p.w, 5 * ROW), cond, { row: ROW, thick: THICK, tag: i });
      s.text(reason, rect(p.x, axisY + T.space.m, p.w, LINE1), { role: "body", name: `panelreason#${i + 1}` });
    });
    s.note("平均通信遅延（発見者を含む 5 人の受信時刻の単純平均）は、どちらも 3.2 s で同じ", A.x, A.y + A.h - kit.textHeight(1, T.type.note), A.w);
  }

  // ---- 8. シミュレーション方法と今後の計画
  {
    const s = deck.content({
      nav: 3, title: "平均遅延をそろえた 3 ケースで、分岐確率を比べる",
      notes: [
        "5 人のマイナー A〜E で、A が最初にブロックを見つけたとする。占有率と受信時刻は、比較のために設定した仮想条件で、現実の観測値ではない。",
        "3 ケースとも受信時刻の集合は 0, 1, 3, 5, 7 秒で、平均は 3.2 秒（発見者 A を含む）。先行研究のモデルは、3 ケースとも同じ分岐確率を予測する。",
        "ケース2と3は計算能力の分布も同じで、B と E の受信時刻を入れ替えただけ。",
        "方法: 各マイナーの採掘の成功を確率的に再現し、A のブロックを受信する前に別のマイナーが採掘に成功した試行の割合を数える。各ケース 100 万回、平均ブロック間隔 600 秒（Bitcoin の値）。",
        "予備実験は実施済み。数理モデル、実装方法、結果と考察は、次回以降のミーティングで順に報告する。",
      ],
    });
    const A = s.area;
    const TW = 640, ROWH = 40;
    const CAP2 = kit.textHeight(2, T.type.caption) + 8;
    s.text("各セル：計算能力の占有率・受信時刻（仮想条件）\nケース2：B が早く受信、ケース3：B が遅く受信", rect(A.x, A.y, TW, CAP2), { role: "caption", lines: 2 });
    const head = ["マイナー", "ケース1：均等", "ケース2", "ケース3"];
    const body = MINERS.map((m) => [m === "A" ? "A（発見者）" : m, ...CONDITIONS.map((c) => `${Math.round(c.shares[m] * 100)}%・${c.delays[m]} s`)]);
    const rowsData = [head, ...body, ["平均受信時刻", ...CONDITIONS.map((c) => `${c.mean.toFixed(1)} s`)]];
    const ty = A.y + CAP2 + T.space.s;
    s.table(rowsData, rect(A.x, ty, TW, ROWH * rowsData.length), { colW: [160, 160, 160, 160], rowH: ROWH, size: T.type.caption, totalRow: true });
    s.box(rect(A.x, ty + 2 * ROWH, TW, ROWH), { line: C.role.big.main, lineW: 2, radius: 0, role: "rowmark" });
    // 右: 検証の方法
    const rx = A.x + TW + T.gap.col2, rw = A.w - TW - T.gap.col2;
    let y = s.label("検証の方法", rx, A.y, rw, { gap: T.space.m });
    const R1 = NUM_H + 6 + LINE1;
    const methods = [
      ["平均受信時刻をそろえる", "先行研究のモデルは同じ予測になる"],
      ["採掘を確率的に再現する", "受信前に別のマイナーが成功した割合"],
      ["均等の場合と比べる", "各ケース 100 万回の試行で比べる"],
    ];
    methods.forEach(([h, d], i) => s.numbered(i + 1, h, rx, y + i * (R1 + T.space.m), rw, { desc: d }));
    // 下: 今後の報告（区切りの線の下に分ける）
    const lineY = ty + ROWH * rowsData.length + T.space.l;
    s.line(A.x, lineY, A.x + A.w, lineY, { color: C.hair, w: 1, role: "divider" });
    const by = lineY + T.space.l;
    const yy = s.label("今後の報告（予備実験は実施済み。次回以降に順に報告する）", A.x, by, A.w, { gap: T.space.m });
    const plan = [["数理モデル", "計算能力の偏りを考慮"], ["実装方法", "シミュレーションの実装"], ["結果と考察", "予備実験の結果と考察"]];
    cols(rect(A.x, yy, A.w, NUM_H), 3, T.gap.col3).forEach((c, i) => s.numbered(i + 1, plan[i][0], c.x, c.y, c.w, { desc: plan[i][1] }));
  }

  // ---- 9. 参考文献
  {
    const s = deck.content({
      nav: null, title: "参考文献",
      notes: ["[1] は PoW の条件、[2] は今回の中心となる先行研究、[3] はシミュレーションの設計の参考、[4] は計算能力の偏りと伝播を扱う関連研究（同様の考え方は既存研究にあり、新規のモデルとは主張しない）。"],
    });
    const A = s.area;
    const refs = [
      ["[1]", "G. Wood, “Ethereum: A Secure Decentralised Generalised Transaction Ledger,”\nBerlin version 934279c, 2022-04-07.",
        "PoW の条件：Sec. 4.3.4 式(55)（p.7）、Sec. 11.5 式(187)（p.16）"],
      ["[2]", "C. Decker and R. Wattenhofer, “Information Propagation in the Bitcoin Network,” IEEE P2P 2013. DOI: 10.1109/P2P.2013.6688704",
        "今回の中心となる先行研究：Sec. III-B, IV（式(1)〜(3)、p.4–8、著者版 PDF のページ）"],
      ["[3]", "M. Alharby and A. van Moorsel, “BlockSim: An Extensible Simulation Tool for Blockchain Systems,” Front. Blockchain 3:28, 2020.",
        "シミュレーションの設計の参考（github.com/maher243/BlockSim、コミット 603361d。コードは転用していない）"],
      ["[4]", "P. Barucca, C. Campajola and J. Xu, “How the interplay between power concentration, competition, and propagation affects the resource efficiency of distributed ledgers,” PNAS Nexus 5(5), pgag135, 2026.",
        "計算能力の偏りと伝播を扱う関連研究。DOI: 10.1093/pnasnexus/pgag135（式は arXiv:2411.10249v1 で確認）"],
    ];
    let y = A.y;
    const L2 = kit.textHeight(2, T.type.caption);
    refs.forEach(([no, text, sub], i) => {
      s.text(no, rect(A.x, y, 44, CAP1), { role: "caption", bold: true, color: C.ink, name: `refno#${i + 1}` });
      s.text(text, rect(A.x + 52, y, A.w - 52, L2), { role: "caption", color: C.ink, lines: 2, name: `ref#${i + 1}` });
      s.text(sub, rect(A.x + 52, y + L2 + 2, A.w - 52, CAP1), { role: "caption", name: `refsub#${i + 1}` });
      y += L2 + 2 + CAP1 + T.space.l;
    });
  }

  await deck.save(OUT);
})();
