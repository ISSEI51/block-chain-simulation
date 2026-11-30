"use strict";
/**
 * figkit: draw.io の図解を、スライドと同じ px の座標で生成して書き出す。
 *
 * - 図の座標の単位はスライドの px と同じ。図をスライドへ等倍で置くと、図の中の文字の大きさがそのままスライド上の大きさになる。
 * - 1 つの .drawio ファイルに複数の図（ページ）を保存する。これが編集可能な元データになる。
 * - 各図は透過 PNG（既定 3 倍）と SVG に書き出す。スライドには PNG を置く（deckkit の S.figure）。
 *   draw.io の SVG は文字を foreignObject で持つため、PowerPoint では文字の表示が保証されない。SVG は Web や文書への再利用のために保存する。
 * - 書き出し範囲は、図の外側に置いた透明な矩形（pad）で固定する。線の太さや矢じりで範囲が変わらない。
 * - セルの id は「役割-連番」。check_drawio.py が役割ごとに寸法・整列・重なりを検査する。
 *
 * mxGraphModel の XML の仕様と draw.io の CLI は drawio スキルに従う。ここでは座標の計算と書式の統一だけを行う。
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { execFileSync } = require("child_process");
const { visibleBox, bodyBox, bleedPng, measure, PT2PX } = require("./deckkit");

/** 図の中の文字の幅の見積もり（px）。size は px。HTML のタグは除く。 */
const textW = (text, size, bold = true) => Math.ceil(Math.max(...String(text).split("<br>").map((l) => measure(l.replace(/<[^>]+>/g, ""), size / PT2PX, bold))));

const PAD = 6;
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const g = (v) => String(Math.round(v * 100) / 100);
const hex = (c) => (c.startsWith("#") ? c : "#" + c);
const fpx = (pt) => Math.round(pt * PT2PX);

function drawioBin() {
  if (process.env.DRAWIO_BIN) return process.env.DRAWIO_BIN;
  const mac = "/Applications/draw.io.app/Contents/MacOS/draw.io";
  try { execFileSync("which", ["drawio"], { stdio: "pipe" }); return "drawio"; } catch (_) { /* PATH にない */ }
  if (fs.existsSync(mac)) return mac;
  throw new Error("draw.io の CLI が見つからない。drawio スキルの「Locating the CLI」に従って導入する");
}

/**
 * 図を 1 つ作る。
 * @param {object} o
 * @param {string} o.name   図の名前（.drawio のページ名・書き出すファイル名）
 * @param {number} o.w      図の幅（px）。スライドに置く幅と同じにする
 * @param {number} o.h      図の高さ（px）
 * @param {object} o.tokens tokens.js
 * @param {string} [o.alt]  図の内容を文章で説明したもの（代替テキスト）
 */
function figure(o) {
  const T = o.tokens;
  const font = `fontFamily=${T.font};`;
  const cells = [];
  const count = {};
  const id = (role) => { count[role] = (count[role] || 0) + 1; return `${role}-${count[role]}`; };
  const fig = { name: o.name, w: o.w, h: o.h, pad: PAD, alt: o.alt || o.name, T };

  const geo = {};
  const anchor = (cid, k) => { const r = geo[cid]; if (!r) throw new Error(`id ${cid} のボックスがない`); return [r.x + k[0] * r.w, r.y + k[1] * r.h]; };
  const vertex = (cid, value, r, style, wrap = true) => {
    geo[cid] = r;
    cells.push(`<mxCell id="${cid}" value="${esc(value)}" style="${esc(font + `html=1;whiteSpace=${wrap ? "wrap" : "nowrap"};` + style)}" vertex="1" parent="1"><mxGeometry x="${g(r.x)}" y="${g(r.y)}" width="${g(r.w)}" height="${g(r.h)}" as="geometry"/></mxCell>`);
    return cid;
  };
  // 書き出し範囲を (-PAD, -PAD)〜(w+PAD, h+PAD) に固定する透明な矩形
  vertex("pad", "", { x: -PAD, y: -PAD, w: o.w + 2 * PAD, h: o.h + 2 * PAD }, "rounded=0;fillColor=none;strokeColor=none;");

  const rounded = (radius) => (radius > 0 ? `rounded=1;absoluteArcSize=1;arcSize=${radius * 2};` : "rounded=0;");
  const role = (name) => {
    const c = T.color.role[name];
    if (!c) throw new Error(`tokens.color.role に ${name} がない`);
    return c;
  };
  const textStyle = (size, color, bold, align = "center", valign = "middle") =>
    `fontSize=${size};fontColor=${hex(color)};fontStyle=${bold ? 1 : 0};align=${align};verticalAlign=${valign};spacing=0;`;
  /** 2 行目を小さく細い文字にした見出し。 */
  const withSub = (text, sub, subSize, subColor) => (sub ? `${text}<br><font style="font-size:${subSize || fpx(T.type.note)}px;font-weight:normal;color:${hex(subColor || T.color.body)}">${sub}</font>` : text);

  /** 領域（主体・システムの範囲）。面は淡い色、線は役割の色。見出しは枠で囲まず fig.text / fig.logo で置く。 */
  fig.region = (r, roleName, opt = {}) => {
    const c = role(roleName);
    const stroke = opt.line === false ? "strokeColor=none;" : `strokeColor=${hex(c.main)};strokeWidth=${T.stroke.region};`;   // opt.line: false で枠線なし（淡い面だけ）
    return vertex(id("region"), "", r, rounded(T.radius.region) + `fillColor=${hex(c.tint)};` + stroke + (opt.dashed ? "dashed=1;dashPattern=6 4;" : ""));
  };
  /** 機能・工程のボックス。白い面に役割の色の線。opt.sub は 2 行目の補足（opt.subSize で大きさを px で指定）。opt.dashed は破線の枠。opt.lineW は線の太さ、opt.fill は面の色（変更点の強調など）。 */
  fig.node = (text, r, roleName, opt = {}) => {
    const c = role(roleName);
    const size = opt.size || fpx(T.type.body);
    return vertex(id(opt.kind || "node"), withSub(text, opt.sub, opt.subSize, opt.subColor), r,
      rounded(T.radius.box) + `fillColor=${hex(opt.fill || "FFFFFF")};strokeColor=${hex(c.main)};strokeWidth=${opt.lineW || T.stroke.box};` +
      textStyle(size, opt.color || T.color.text, opt.bold !== false) + (opt.dashed ? "dashed=1;dashPattern=6 4;" : ""));
  };
  /** 塗りつぶしたボックス。1 つの図で最も強調する要素（結果・主役）に 1 か所だけ使う。 */
  fig.solid = (text, r, roleName, opt = {}) => {
    const c = role(roleName);
    return vertex(id("solid"), withSub(text, opt.sub, opt.subSize, "FFFFFF"), r,
      rounded(opt.radius ?? T.radius.box) + `fillColor=${hex(c.main)};strokeColor=${hex(c.main)};strokeWidth=${T.stroke.box};` + textStyle(opt.size || fpx(T.type.body), "FFFFFF", true));
  };
  /**
   * 背景の帯（時間帯・区分などを示す、線のない淡い面）。矢印や線がこの上を通ってよい。
   * 文字は入れない（見出しは f.text で置く）。
   */
  fig.band = (r, opt = {}) =>
    vertex(id("band"), "", r, rounded(opt.radius || 0) + `fillColor=${hex(opt.fill || T.color.surface)};strokeColor=none;`);
  /** 任意の書式の矩形。 */
  fig.rect = (r, opt = {}) =>
    vertex(id(opt.kind || "rect"), opt.text || "", r,
      rounded(opt.radius || 0) + `fillColor=${opt.fill ? hex(opt.fill) : "none"};strokeColor=${opt.line ? hex(opt.line) : "none"};strokeWidth=${opt.lineW || T.stroke.hair};` +
      (opt.dashed ? "dashed=1;dashPattern=6 4;" : "") + textStyle(opt.size || fpx(T.type.body), opt.color || T.color.text, opt.bold !== false));
  /**
   * 文字。中心 (x, y) に置く。align が left のとき x は左端、right のとき x は右端。
   * 幅 w を省略すると文字数から計算する。
   */
  fig.text = (text, x, y, opt = {}) => {
    const size = opt.size || fpx(T.type.body);
    const lines = String(text).split("<br>");
    const w = opt.w || textW(text, size, opt.bold !== false) + 6;
    const h = opt.h || Math.ceil(lines.length * size * 1.25 + 4);
    const align = opt.align || "center";
    const left = align === "left" ? x : align === "right" ? x - w : x - w / 2;
    // 文字だけのセルは折り返さない（改行は <br> で指定する）。枠の幅の見積もりが足りなくても、意図しない改行が起きない
    return vertex(id(opt.kind || "text"), text, { x: left, y: y - h / 2, w, h }, "text;" + textStyle(size, opt.color || T.color.text, opt.bold !== false, align) + (opt.bg ? `fillColor=${hex(opt.bg)};` : ""), false);
  };
  /**
   * 線のそばに置くラベル（線の上ではなく、線から 12 px 以上離した位置に置く）。中心 (x, y)。
   * 線の途中にラベルを置く場合は、f.arrow / f.link の label を使う（線に切れ目を作り、線と文字が重ならない）。
   * 背景色の面で線を隠す方法は使わない（PDF のビューアによって、面の縁に灰色の線が出る）。
   */
  fig.edgeLabel = (text, x, y, opt = {}) => {
    const size = opt.size || fpx(T.type.caption);
    const w = opt.w || textW(text, size, opt.bold !== false) + 8;
    const h = opt.h || Math.ceil(size * 1.5);
    const align = opt.align || "center";
    const left = align === "left" ? x : align === "right" ? x - w : x - w / 2;
    return vertex(id("edgelabel"), text, { x: left, y: y - h / 2, w, h }, "text;" + textStyle(size, opt.color || T.color.muted, opt.bold !== false, align), false);
  };
  /** 状態を示す小さなラベル（例: 「現在」「開発中」）。中心 (x, y)。opt.role / opt.solid / opt.outline（白い面 + 線）。 */
  fig.chip = (text, x, y, opt = {}) => {
    const c = opt.role ? role(opt.role) : null;
    const size = opt.size || fpx(T.type.note);
    const w = opt.w || textW(text, size) + 2 * 14;
    const h = opt.h || Math.ceil(size * 1.6);
    // opt.outline: 白い面 + 役割の色の線（同じ役割の淡い面の上に置くと、淡い面のラベルは見えなくなるため）
    const face = opt.outline ? `fillColor=#FFFFFF;strokeColor=${hex(c ? c.main : T.color.muted)};strokeWidth=1;` : `fillColor=${hex(c ? (opt.solid ? c.main : c.tint) : T.color.hair)};strokeColor=none;`;
    return vertex(id("chip"), text, { x: x - w / 2, y: y - h / 2, w, h },
      `rounded=1;absoluteArcSize=1;arcSize=${h};` + face + textStyle(size, c ? (opt.solid && !opt.outline ? "FFFFFF" : c.text) : T.color.ink, true));
  };
  /** 円（タイムラインの点、番号の丸）。中心 (x, y)・半径 r。 */
  fig.dot = (x, y, r, color, opt = {}) =>
    vertex(id("dot"), opt.text || "", { x: x - r, y: y - r, w: 2 * r, h: 2 * r }, `ellipse;fillColor=${hex(color)};strokeColor=${hex(opt.line || "FFFFFF")};strokeWidth=${opt.lineW ?? 2};` + textStyle(opt.size || fpx(T.type.caption), opt.color || "FFFFFF", true));

  const edgeStyle = (opt) => {
    const c = opt.role ? role(opt.role).main : opt.color || T.color.ink;
    const sub = opt.kind === "sub";
    let st = `endArrow=${opt.arrow === false ? "none" : "block"};endFill=1;endSize=${sub ? T.arrow.subHead : T.arrow.head};strokeColor=${hex(c)};strokeWidth=${opt.w || (sub ? T.stroke.sub : T.stroke.arrow)};`;
    if (opt.both) st += `startArrow=block;startFill=1;startSize=${sub ? T.arrow.subHead : T.arrow.head};`;
    if (opt.points || opt.orth) st += `edgeStyle=orthogonalEdgeStyle;rounded=1;arcSize=${T.radius.box * 2};`;
    if (opt.dashed) st += "dashed=1;dashPattern=6 4;";
    if (opt.exit) st += `exitX=${opt.exit[0]};exitY=${opt.exit[1]};exitDx=0;exitDy=0;`;
    if (opt.entry) st += `entryX=${opt.entry[0]};entryY=${opt.entry[1]};entryDx=0;entryDy=0;`;
    return st;
  };
  const ptsXml = (pts) => (pts.length ? '<Array as="points">' + pts.map(([x, y]) => `<mxPoint x="${g(x)}" y="${g(y)}"/>`).join("") + "</Array>" : "");
  const pushEdge = (cid, style, o2) => {
    let geoXml = '<mxGeometry relative="1" as="geometry">';
    if (o2.sp) geoXml += `<mxPoint x="${g(o2.sp[0])}" y="${g(o2.sp[1])}" as="sourcePoint"/>`;
    if (o2.tp) geoXml += `<mxPoint x="${g(o2.tp[0])}" y="${g(o2.tp[1])}" as="targetPoint"/>`;
    geoXml += ptsXml(o2.points || []) + "</mxGeometry>";
    cells.push(`<mxCell id="${cid}" value="" style="${esc(font + "html=1;" + style)}" edge="1" parent="1"${o2.source ? ` source="${o2.source}"` : ""}${o2.target ? ` target="${o2.target}"` : ""}>${geoXml}</mxCell>`);
    return cid;
  };
  /**
   * 線の途中にラベルを置く。折れ線 P（[[x, y], ...]。すべて水平・垂直に並ぶ）の上の位置 at を中心に切れ目を作り、
   * 切れ目の前後を 2 本の線として描く。戻り値は矢じりを持つ後半の線の id。
   */
  const splitWithLabel = (P, opt, ends) => {
    for (let i = 0; i < P.length - 1; i++) {
      if (Math.abs(P[i][0] - P[i + 1][0]) > 0.5 && Math.abs(P[i][1] - P[i + 1][1]) > 0.5) {
        throw new Error(`label を使う線は、exit・points・entry の各点を水平・垂直に並べる（${P[i]} → ${P[i + 1]} が斜め）: ${opt.label}`);
      }
    }
    const len = (i) => Math.abs(P[i][0] - P[i + 1][0]) + Math.abs(P[i][1] - P[i + 1][1]);
    let seg = 0, at = opt.labelAt;
    if (at) {
      let best = 1e9;
      for (let i = 0; i < P.length - 1; i++) {
        const horiz = Math.abs(P[i][1] - P[i + 1][1]) <= 0.5;
        const d = horiz ? Math.abs(at[1] - P[i][1]) + Math.max(0, Math.min(P[i][0], P[i + 1][0]) - at[0], at[0] - Math.max(P[i][0], P[i + 1][0]))
          : Math.abs(at[0] - P[i][0]) + Math.max(0, Math.min(P[i][1], P[i + 1][1]) - at[1], at[1] - Math.max(P[i][1], P[i + 1][1]));
        if (d < best) { best = d; seg = i; }
      }
    } else {
      for (let i = 1; i < P.length - 1; i++) if (len(i) > len(seg)) seg = i;
      at = [(P[seg][0] + P[seg + 1][0]) / 2, (P[seg][1] + P[seg + 1][1]) / 2];
    }
    const size = opt.labelSize || fpx(T.type.caption);
    const tw = textW(opt.label, size), th = Math.ceil(size * 1.3);
    const horiz = Math.abs(P[seg][1] - P[seg + 1][1]) <= 0.5;
    const half = (horiz ? tw / 2 + 12 : th / 2 + 6);
    const dir = horiz ? Math.sign(P[seg + 1][0] - P[seg][0]) : Math.sign(P[seg + 1][1] - P[seg][1]);
    const c = horiz ? [at[0], P[seg][1]] : [P[seg][0], at[1]];
    const g1 = horiz ? [c[0] - dir * half, c[1]] : [c[0], c[1] - dir * half];
    const g2 = horiz ? [c[0] + dir * half, c[1]] : [c[0], c[1] + dir * half];
    if (len(seg) < 2 * half + 40) throw new Error(`ラベル「${opt.label}」を置く線分が短い（${Math.round(len(seg))} px）。線分を長くするか、f.edgeLabel で線のそばに置く`);
    const base = edgeStyle({ ...opt, points: null, orth: false, exit: null, entry: null }) + `rounded=1;arcSize=${T.radius.box * 2};`;
    const kind = opt.dashed ? "edge-dashed" : "edge";
    // 前半（矢じりなし）
    pushEdge(id(kind + "-head"), base.replace(/endArrow=\w+;/, "endArrow=none;").replace(/startArrow=\w+;/, opt.both ? "$&" : "") + (ends.source && opt.exit ? `exitX=${opt.exit[0]};exitY=${opt.exit[1]};exitDx=0;exitDy=0;` : ""),
      { source: ends.source, sp: ends.source ? null : P[0], points: P.slice(1, seg + 1), tp: g1 });
    // 後半（矢じりあり）
    const cid = pushEdge(id(kind), base.replace(/startArrow=\w+;startFill=1;startSize=\d+;/, "") + (ends.target && opt.entry ? `entryX=${opt.entry[0]};entryY=${opt.entry[1]};entryDx=0;entryDy=0;` : ""),
      { target: ends.target, tp: ends.target ? null : P[P.length - 1], points: P.slice(seg + 1, P.length - 1), sp: g2 });
    const col = opt.labelColor || (opt.role ? role(opt.role).text : T.color.muted);
    vertex(id("edgelabel"), opt.label, { x: c[0] - tw / 2 - 2, y: c[1] - th / 2, w: tw + 4, h: th }, "text;" + textStyle(size, col, true), false);
    return cid;
  };
  /**
   * 接続線の矢印。from / to はボックスの id。
   * opt.exit / opt.entry: 接続する位置（[0〜1, 0〜1]。例: 右辺の中央は [1, 0.5]）。必ず指定し、矢印の中心を接続先の中心にそろえる。
   * opt.points: 折れ線の経由点 [[x, y], ...]。opt.dashed: 手動の操作・未確定・将来構想。opt.role / opt.color: 色。
   * opt.kind: "sub" は細い補助の矢印。
   * opt.label: 線の途中に置くラベル（線に切れ目を作る）。opt.labelAt: ラベルの中心 [x, y]（省略すると最も長い線分の中央）。
   *   label を使う場合は、exit・points・entry の各点を水平・垂直に並べる（折れ曲がる点をすべて points に書く）。
   */
  fig.arrow = (from, to, opt = {}) => {
    if (opt.label) {
      if (!opt.exit || !opt.entry) throw new Error("label を使う矢印には exit と entry を指定する");
      return splitWithLabel([anchor(from, opt.exit), ...(opt.points || []), anchor(to, opt.entry)], opt, { source: from, target: to });
    }
    return pushEdge(id(opt.dashed ? "edge-dashed" : "edge"), edgeStyle(opt), { source: from, target: to, points: opt.points || [] });
  };
  /** 2 点を結ぶ線・矢印（ボックスに接続しない。工程の間の小さな矢印、タイムラインの軸など）。opt.label で線の途中にラベルを置ける。 */
  fig.link = (x1, y1, x2, y2, opt = {}) => {
    if (opt.label) return splitWithLabel([[x1, y1], ...(opt.points || []), [x2, y2]], opt, {});
    return pushEdge(id(opt.arrow === false ? "rule" : "link"), edgeStyle(opt), { sp: [x1, y1], tp: [x2, y2], points: opt.points || [] });
  };
  /**
   * 数式・概念の記号（× → + =）。接続線ではなく独立した図形として、ボックスの間の中央 (x, y) に置く。
   * 文字ではなく図形で描く（文字はフォントの字形の位置で中心が数 px ずれる）。ボックスには接触させない。
   */
  fig.symbol = (kind, x, y, size, color) => {
    const c = hex(color || T.color.ink);
    const r = { x: x - size / 2, y: y - size / 2, w: size, h: size };
    if (kind === "times") return vertex(id("symbol"), "", r, `shape=cross;size=0.22;rotation=45;fillColor=${c};strokeColor=none;`);
    if (kind === "plus") return vertex(id("symbol"), "", r, `shape=cross;size=0.22;fillColor=${c};strokeColor=none;`);
    if (kind === "arrow") return vertex(id("symbol"), "", { x: x - size * 0.66, y: y - size * 0.4, w: size * 1.32, h: size * 0.8 }, `shape=singleArrow;arrowWidth=0.28;arrowSize=0.4;fillColor=${c};strokeColor=none;`);
    if (kind === "equals") {
      const t = size * 0.22;
      vertex(id("symbol"), "", { x: r.x, y: y - t * 1.5, w: size, h: t }, `rounded=0;fillColor=${c};strokeColor=none;`);
      return vertex(id("symbol-part"), "", { x: r.x, y: y + t * 0.5, w: size, h: t }, `rounded=0;fillColor=${c};strokeColor=none;`);
    }
    throw new Error(`記号 ${kind} は未対応（times / plus / arrow / equals）`);
  };
  /**
   * 正式ロゴ（loadLogo の戻り値）。文字の帯（logo.body）の高さを bodyH にし、帯の縦の中心・見える範囲の横の中心を (x, y) にして置く。
   * 縦横比は変えない。SVG の透明な余白と、文字の上下に伸びる字形の分は自動で補正する。
   * 複数のロゴを並べるときは、同じ bodyH を渡す（文字の大きさがそろう）。
   */
  fig.logo = (logo, x, y, bodyH) => {
    const v = logo.visible, b = logo.body || logo.visible;
    const h = bodyH / (b.y1 - b.y0);
    const w = h * logo.ratio;
    const left = x - w * (v.x0 + v.x1) / 2, top = y - h * (b.y0 + b.y1) / 2;
    cells.push(`<mxCell id="${id("logo")}" value="" style="${esc("shape=image;html=1;imageAspect=1;aspect=fixed;image=" + logo.uri + ";")}" vertex="1" parent="1"><mxGeometry x="${g(left)}" y="${g(top)}" width="${g(w)}" height="${g(h)}" as="geometry"/></mxCell>`);
    return { x: x - w * (v.x1 - v.x0) / 2, y: y - bodyH / 2, w: w * (v.x1 - v.x0), h: bodyH };
  };
  /** 確認用のガイド線。exportAll の guides: true のときだけ書き出す。成果物には含めない。 */
  fig.guide = (x1, y1, x2, y2) => { fig._guides.push([x1, y1, x2, y2]); };
  fig._guides = [];

  fig.xml = (guides = false) => {
    let extra = "";
    if (guides) {
      fig._guides.forEach(([x1, y1, x2, y2], i) => {
        extra += `<mxCell id="guide-${i + 1}" value="" style="html=1;endArrow=none;strokeColor=#00B3FF;strokeWidth=0.75;dashed=1;dashPattern=2 2;" edge="1" parent="1"><mxGeometry relative="1" as="geometry"><mxPoint x="${g(x1)}" y="${g(y1)}" as="sourcePoint"/><mxPoint x="${g(x2)}" y="${g(y2)}" as="targetPoint"/></mxGeometry></mxCell>`;
      });
    }
    return `<diagram id="${esc(o.name)}" name="${esc(o.name)}"><mxGraphModel dx="0" dy="0" grid="1" gridSize="2" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="0" pageScale="1" pageWidth="${o.w}" pageHeight="${o.h}" math="0" shadow="0"><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells.join("")}${extra}</root></mxGraphModel></diagram>`;
  };
  fig.fpx = fpx;
  return fig;
}

/**
 * 図をまとめて 1 つの .drawio に保存し、図ごとに透過 PNG（と SVG）を書き出す。
 * 内容が前回と同じ図は書き出しを省略する。各 fig に png / svg / scale を設定して返す。
 * @param {string} drawioFile 保存先（例: drawio/資料名_図解.drawio）
 * @param {object[]} figs
 * @param {object} [opt] scale: 既定 3。svg: SVG も書き出す（既定 true）。guides: ガイド線を重ねた確認用の PNG を別名で書き出す
 */
function exportAll(drawioFile, figs, opt = {}) {
  const scale = opt.scale || 3;
  const dir = path.dirname(drawioFile);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(drawioFile, `<mxfile host="drawio" agent="presentation-design">${figs.map((f) => f.xml(false)).join("")}</mxfile>\n`);
  const cacheFile = path.join(dir, ".figkit-cache.json");
  let cache = {};
  try { cache = JSON.parse(fs.readFileSync(cacheFile, "utf8")); } catch (_) { /* 初回 */ }
  const bin = drawioBin();
  const run = (args) => execFileSync(bin, args, { stdio: "pipe", timeout: 120000 });
  figs.forEach((f, i) => {
    const base = path.join(dir, f.name);
    const hash = crypto.createHash("sha1").update(f.xml(false) + scale).digest("hex");
    f.png = base + ".png";
    f.svg = base + ".svg";
    f.scale = scale;
    if (cache[f.name] !== hash || !fs.existsSync(f.png)) {
      run(["-x", "-f", "png", "-t", "-s", String(scale), "-p", String(i + 1), "-o", f.png, drawioFile]);
      bleedPng(f.png, f.T.color.bg);   // 透明な画素の色を背景色にする（白い面の境界に灰色の線が出るのを防ぐ）
      if (opt.svg !== false) run(["-x", "-f", "svg", "-t", "-p", String(i + 1), "-o", f.svg, drawioFile]);
      cache[f.name] = hash;
    }
    // 書き出した大きさが (寸法 + 余白) と違う場合、図の要素が図の範囲の外に出ている
    const b = fs.readFileSync(f.png);
    const ow = b.readUInt32BE(16) / scale - (f.w + 2 * PAD), oh = b.readUInt32BE(20) / scale - (f.h + 2 * PAD);
    if (ow > 3 || oh > 3) console.error(JSON.stringify({ warning: `図 ${f.name} の要素が、図の範囲（${f.w} x ${f.h}）の外に ${Math.round(ow)} x ${Math.round(oh)} px 出ている。矢じり・線・文字を範囲の内側に収める` }));
  });
  // 名前を変えた図・削除した図の、前回の書き出し結果を消す
  const current = new Set(figs.map((f) => f.name));
  for (const old of Object.keys(cache)) {
    if (current.has(old)) continue;
    for (const ext of [".png", ".svg", ".guides.png"]) { try { fs.unlinkSync(path.join(dir, old + ext)); } catch (_) { /* ない */ } }
    delete cache[old];
  }
  fs.writeFileSync(cacheFile, JSON.stringify(cache, null, 1));
  if (opt.guides) {
    const gfile = path.join(dir, ".guides.drawio");
    fs.writeFileSync(gfile, `<mxfile>${figs.map((f) => f.xml(true)).join("")}</mxfile>\n`);
    figs.forEach((f, i) => run(["-x", "-f", "png", "-s", "2", "-p", String(i + 1), "-o", path.join(dir, f.name + ".guides.png"), gfile]));
    fs.unlinkSync(gfile);
  }
  return figs;
}

/**
 * 正式ロゴの SVG を読み込む。透過 PNG（スライドへ直接置く用）を作り、見える範囲（透明な余白を除いた範囲）を測る。
 * ロゴを文字や図形で作り直さない。縦横比・色は変えない。
 * @returns {{ svg, png, uri, ratio, visible: {x0,y0,x1,y1}, body: {x0,y0,x1,y1} }}
 */
function loadLogo(svgFile, outDir, opt = {}) {
  const src = fs.readFileSync(svgFile, "utf8");
  const vb = /viewBox\s*=\s*"([^"]+)"/.exec(src);
  let w, h;
  if (vb) { const p = vb[1].trim().split(/[\s,]+/).map(Number); w = p[2]; h = p[3]; }
  else { w = parseFloat((/\swidth\s*=\s*"([\d.]+)/.exec(src) || [])[1]); h = parseFloat((/\sheight\s*=\s*"([\d.]+)/.exec(src) || [])[1]); }
  if (!(w > 0 && h > 0)) throw new Error(`SVG の大きさを読めない: ${svgFile}`);
  const ratio = w / h;
  const uri = "data:image/svg+xml," + Buffer.from(src).toString("base64");
  fs.mkdirSync(outDir, { recursive: true });
  const name = path.basename(svgFile).replace(/\.svg$/i, "");
  const png = path.join(outDir, name + ".png");
  const pxH = opt.height || 800;
  if (!fs.existsSync(png) || fs.statSync(png).mtimeMs < fs.statSync(svgFile).mtimeMs) {
    const tmp = path.join(outDir, `.${name}.drawio`);
    const cell = `<mxCell id="logo-1" value="" style="${esc("shape=image;html=1;imageAspect=1;aspect=fixed;image=" + uri + ";")}" vertex="1" parent="1"><mxGeometry x="0" y="0" width="${g(100 * ratio)}" height="100" as="geometry"/></mxCell>`;
    fs.writeFileSync(tmp, `<mxfile><diagram id="logo" name="logo"><mxGraphModel page="0"><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cell}</root></mxGraphModel></diagram></mxfile>`);
    execFileSync(drawioBin(), ["-x", "-f", "png", "-t", "-s", String(pxH / 100), "-o", png, tmp], { stdio: "pipe", timeout: 120000 });
    fs.unlinkSync(tmp);
    bleedPng(png, opt.bg || "FFFFFF");
  }
  const visible = visibleBox(png);
  const body = bodyBox(png);   // 文字の帯（上下に伸びる字形を除いた範囲）。ロゴの大きさは、この帯の高さでそろえる
  return { svg: svgFile, png, uri, ratio, visible, body };
}

/** 線の途中にラベル（f.arrow の label）を置くために必要な、線分の長さ（px）。ボックスの間隔を決めるときに使う。 */
const labelGap = (text, T, size) => textW(text, size || fpx(T.type.caption)) + 64;

module.exports = { figure, exportAll, loadLogo, labelGap, PAD, fpx };
