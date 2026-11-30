"use strict";
/**
 * deckkit: pptxgenjs の上に置く部品集。
 *
 * 目的: 座標・寸法・文字の大きさ・色を tokens.js の値だけで決め、全ページで同じ枠と同じ部品を使う。
 *  - 座標と寸法はすべて px（スライド 1280 x 720）。pptxgenjs の inch へは px() で変換する。
 *  - 等分割・中央寄せは cols() / rows() / centerIn() で計算する。数値を目視で調整しない。
 *  - 文字が枠に収まらない場合は、文字を小さくせずに警告する（save() が一覧を出力する）。
 *  - 図形の名前（objectName）は「役割#連番」。check_deck.py が同じ役割の寸法・位置・文字の大きさを比較する。
 *
 * PowerPoint ファイルの仕様に関する注意点（色の書き方、影、箇条書きなど）は pptx スキルに従う。
 */
const fs = require("fs");
const zlib = require("zlib");
const pptxgen = require("pptxgenjs");

const px = (v) => v / 96;
const PT2PX = 96 / 72;

// ------------------------------------------------------------------ 幾何
const rect = (x, y, w, h) => ({ x, y, w, h });
const right = (r) => r.x + r.w;
const bottom = (r) => r.y + r.h;
const cx = (r) => r.x + r.w / 2;
const cy = (r) => r.y + r.h / 2;
const inset = (r, d, dy) => rect(r.x + d, r.y + (dy ?? d), r.w - 2 * d, r.h - 2 * (dy ?? d));

/** 領域 r を n 列に等分割する（列の間隔は gap）。 */
function cols(r, n, gap) {
  const w = (r.w - gap * (n - 1)) / n;
  return Array.from({ length: n }, (_, i) => rect(r.x + i * (w + gap), r.y, w, r.h));
}
/** 領域 r を n 行に等分割する（行の間隔は gap）。 */
function rows(r, n, gap) {
  const h = (r.h - gap * (n - 1)) / n;
  return Array.from({ length: n }, (_, i) => rect(r.x, r.y + i * (h + gap), r.w, h));
}
/** 領域 r を比率 ratios で横に分割する（例: [3, 2]）。 */
function split(r, ratios, gap) {
  const sum = ratios.reduce((a, b) => a + b, 0);
  const avail = r.w - gap * (ratios.length - 1);
  let x = r.x;
  return ratios.map((k) => {
    const w = (avail * k) / sum;
    const out = rect(x, r.y, w, r.h);
    x += w + gap;
    return out;
  });
}
/** w x h の要素を領域 r の中央に置いたときの矩形。 */
const centerIn = (r, w, h) => rect(r.x + (r.w - w) / 2, r.y + (r.h - h) / 2, w, h);

// ------------------------------------------------------------------ 文字幅の見積もり
// ヒラギノ角ゴ（W3 / W6）の字幅を、字形の種類ごとにまとめた値（em）。全角文字は 1 em。
// レンダリング前に「収まらない」ことを検出するための値で、最終的な判定は check_deck.py（レンダリング結果の文字の位置）で行う。
function charEm(ch, bold) {
  const c = ch.codePointAt(0);
  if (c === 0x20) return 0.34;
  if (c < 0x80) {
    if (ch >= "A" && ch <= "Z") return ch === "I" ? (bold ? 0.3 : 0.25) : /[MW]/.test(ch) ? (bold ? 1.04 : 0.98) : bold ? 0.77 : 0.72;
    if (ch >= "a" && ch <= "z") return /[ijl]/.test(ch) ? (bold ? 0.28 : 0.24) : /[frt]/.test(ch) ? (bold ? 0.48 : 0.42) : ch === "m" ? (bold ? 1.01 : 0.93) : ch === "w" ? (bold ? 0.85 : 0.77) : bold ? 0.63 : 0.58;
    if (ch >= "0" && ch <= "9") return bold ? 0.715 : 0.66;
    if (ch === "%") return bold ? 0.94 : 0.88;
    if (/[.,:;'|!]/.test(ch)) return bold ? 0.28 : 0.25;
    return bold ? 0.47 : 0.42;
  }
  if (c >= 0xff61 && c <= 0xff9f) return 0.5; // 半角カナ
  return 1.0;
}
function toPlain(content) {
  if (Array.isArray(content)) {
    return content.map((r) => (typeof r === "string" ? r : (r.text || "") + (r.options && r.options.breakLine ? "\n" : ""))).join("");
  }
  return String(content ?? "");
}
function lineWidth(str, pt, bold) {
  let em = 0;
  for (const ch of str) em += charEm(ch, bold);
  return em * pt * PT2PX;
}
/** 最も長い行の幅（px）。content が run の配列の場合は、run ごとの大きさ・太さ（options.fontSize / options.bold）で測る。 */
function measure(content, pt, bold = false) {
  if (Array.isArray(content)) {
    let cur = 0, max = 0;
    for (const r of content) {
      const o = (typeof r === "object" && r.options) || {};
      const parts = String(typeof r === "string" ? r : r.text || "").split("\n");
      parts.forEach((part, i) => {
        if (i > 0) { max = Math.max(max, cur); cur = 0; }
        cur += lineWidth(part, o.fontSize || pt, o.bold ?? bold);
      });
      if (o.breakLine) { max = Math.max(max, cur); cur = 0; }
    }
    return Math.max(max, cur);
  }
  return Math.max(0, ...toPlain(content).split("\n").map((l) => lineWidth(l, pt, bold)));
}
/** 複数行の文字に必要な枠の高さ（px）。行間 lh の既定は 1.3。フォントの 1 行の高さ（約 1.17 em）を含めた値。 */
const textHeight = (lines, pt, lh = 1.3) => Math.ceil(lines * pt * PT2PX * lh * 1.17);
/** 部品の中の文字の枠の高さ（px）。1 行は文字の大きさの 1.45 倍、複数行は textHeight と同じ値（S.text の検査と一致させる）。 */
const boxHeight = (lines, pt) => (lines > 1 ? textHeight(lines, pt) : Math.round(pt * PT2PX * 1.45));
/** 幅 w に流し込んだときの行数の見積もり。 */
function lineCount(content, pt, bold, w) {
  let n = 0;
  for (const l of toPlain(content).split("\n")) n += Math.max(1, Math.ceil(lineWidth(l, pt, bold) / w - 0.02));
  return n;
}

// ------------------------------------------------------------------ 画像の大きさ・見える範囲
function pngSize(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error("PNG ではない");
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}
function jpegSize(buf) {
  let i = 2;
  while (i < buf.length) {
    if (buf[i] !== 0xff) { i++; continue; }
    const m = buf[i + 1];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { w: buf.readUInt16BE(i + 7), h: buf.readUInt16BE(i + 5) };
    i += 2 + buf.readUInt16BE(i + 2);
  }
  throw new Error("JPEG の大きさを読めない");
}
function imageSize(file) {
  const buf = fs.readFileSync(file);
  if (buf[0] === 0x89) return pngSize(buf);
  if (buf[0] === 0xff && buf[1] === 0xd8) return jpegSize(buf);
  throw new Error(`PNG / JPEG 以外は直接置けない: ${file}（SVG は figkit.rasterizeSvg で透過 PNG にする）`);
}
/** 8 bit RGBA・非インターレースの PNG を画素の配列にする。それ以外の形式は null。 */
function decodePng(buf) {
  const { w, h } = pngSize(buf);
  if (buf[24] !== 8 || buf[25] !== 6 || buf[28] !== 0) return null;
  const chunks = [];
  for (let p = 8; p < buf.length;) {
    const len = buf.readUInt32BE(p), type = buf.toString("ascii", p + 4, p + 8);
    if (type === "IDAT") chunks.push(buf.subarray(p + 8, p + 8 + len));
    p += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(chunks));
  const bpp = 4, stride = w * bpp;
  const data = Buffer.alloc(stride * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1, dst = y * stride, up = dst - stride;
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? data[dst + i - bpp] : 0, b = y > 0 ? data[up + i] : 0, c = i >= bpp && y > 0 ? data[up + i - bpp] : 0;
      let v = raw[src + i];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const p0 = a + b - c, pa = Math.abs(p0 - a), pb = Math.abs(p0 - b), pc = Math.abs(p0 - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      data[dst + i] = v & 255;
    }
  }
  return { w, h, data };
}

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function encodePng({ w, h, data }) {
  const stride = w * 4, raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) data.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  const chunk = (type, body) => {
    const out = Buffer.alloc(12 + body.length);
    out.writeUInt32BE(body.length, 0); out.write(type, 4, "ascii"); body.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, 8 + body.length)), 8 + body.length);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw, { level: 6 })), chunk("IEND", Buffer.alloc(0))]);
}

/**
 * 透過 PNG の完全に透明な画素の色を、背景色に書き換える（透明度は変えない）。
 * draw.io が書き出す PNG は透明な画素の色が黒のため、画像を非可逆圧縮・縮小する処理で、図形の縁に暗い色がにじむことがある。
 * 背景色にしておくと、にじむ色が背景と同じ色になる。
 */
function bleedPng(file, bgHex = "FFFFFF") {
  const img = decodePng(fs.readFileSync(file));
  if (!img) return false;
  const r = parseInt(bgHex.slice(0, 2), 16), g2 = parseInt(bgHex.slice(2, 4), 16), b = parseInt(bgHex.slice(4, 6), 16);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] === 0) { d[i] = r; d[i + 1] = g2; d[i + 2] = b; }
  fs.writeFileSync(file, encodePng(img));
  return true;
}

/**
 * 透過 PNG（8 bit RGBA・非インターレース）の、不透明な画素の範囲を 0〜1 の比率で返す。
 * ロゴの SVG には透明な余白があるため、見た目の大きさと位置をそろえるには、画像の枠ではなくこの範囲を使う。
 */
function visibleBox(file) {
  const buf = fs.readFileSync(file);
  const { w, h } = pngSize(buf);
  const img = decodePng(buf);
  if (!img) return { x0: 0, y0: 0, x1: 1, y1: 1, w, h };
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (img.data[(y * w + x) * 4 + 3] > 24) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
    }
  }
  if (maxX < 0) return { x0: 0, y0: 0, x1: 1, y1: 1, w, h };
  return { x0: minX / w, y0: minY / h, x1: (maxX + 1) / w, y1: (maxY + 1) / h, w, h };
}

/**
 * ロゴの「文字の帯」の範囲を返す（横は見える範囲、縦は文字が並ぶ行の範囲）。
 * 字形の一部が上下に伸びたロゴ（例: 文字より上に伸びる線を持つロゴ）は、見える範囲の高さでそろえると文字の大きさがそろわない。
 * 文字が並ぶ行では、不透明な画素が見える範囲の横幅のほぼ全体に広がる。伸びた字形だけの行では、一部にしかない。
 * 不透明な画素の横の広がりが、見える範囲の幅の 60% 以上ある、連続した最も長い行の範囲を、文字の帯として扱う。
 */
function bodyBox(file) {
  const img = decodePng(fs.readFileSync(file));
  const v = visibleBox(file);
  if (!img) return v;
  const { w, h, data } = img;
  const visW = (v.x1 - v.x0) * w;
  const wide = new Array(h).fill(false);
  for (let y = 0; y < h; y++) {
    let lo = -1, hi = -1;
    for (let x = 0; x < w; x++) if (data[(y * w + x) * 4 + 3] > 24) { if (lo < 0) lo = x; hi = x; }
    wide[y] = lo >= 0 && hi - lo >= visW * 0.6;
  }
  let best = [0, -1], cur = -1;
  for (let y = 0; y <= h; y++) {
    if (y < h && wide[y]) { if (cur < 0) cur = y; }
    else if (cur >= 0) { if (y - cur > best[1] - best[0] + 1) best = [cur, y - 1]; cur = -1; }
  }
  if (best[1] < 0) return v;
  return { x0: v.x0, x1: v.x1, y0: best[0] / h, y1: (best[1] + 1) / h, w, h };
}

// ------------------------------------------------------------------ Deck
/**
 * @param {object} o
 * @param {object} o.tokens      tokens.js
 * @param {string} o.title       資料名（ファイルのプロパティ）
 * @param {string[]} [o.nav]     右上の進行表示（章の名前）。ページ数が少なく不要な場合は省略する
 * @param {string} [o.conclusionLabel]  結論のラベル。既定は「結論」
 * @param {boolean} [o.pageNumbers]     ページ番号を表示する。既定は true
 */
/**
 * 数式の添字（P_b、w_i、λ_i、t_C など）を下付き文字の run に変える（この資料で追加）。
 * 1 文字の記号 + "_" + 1〜2 文字の添字だけを対象にする（fork_probability.py のような名前は変えない）。
 */
const SUB_RE = /([A-Za-zλΣ])_([A-Za-z0-9]{1,2})(?![A-Za-z0-9_])/g;
function richify(content, size, min = 12) {
  if (typeof content !== "string" || !SUB_RE.test(content)) return content;
  SUB_RE.lastIndex = 0;
  const runs = [];
  let last = 0, m;
  while ((m = SUB_RE.exec(content))) {
    const before = content.slice(last, m.index) + m[1];
    if (before) runs.push({ text: before, options: {} });
    // ベースラインを下げる指定（subscript / baseline）は LibreOffice が大きさをさらに自動で縮めるため使わず、
    // 大きさだけを 80%（下限 min pt）にする。PowerPoint と PDF で同じ見え方になる
    runs.push({ text: m[2], options: size ? { fontSize: Math.max(min, Math.round(size * 0.8 * 2) / 2) } : { subscript: true } });
    last = m.index + m[0].length;
  }
  if (last < content.length) runs.push({ text: content.slice(last), options: {} });
  // 改行を含む run は、pptxgenjs の breakLine で分ける
  const out = [];
  for (const r of runs) {
    const parts = r.text.split("\n");
    parts.forEach((t, i) => out.push({ text: t, options: { ...r.options, ...(i < parts.length - 1 ? { breakLine: true } : {}) } }));
  }
  return out.filter((r) => r.text !== "" || r.options.breakLine);
}

function createDeck(o) {
  const T = o.tokens;
  const M = T.margin.x, W = T.slide.w, H = T.slide.h, CW = W - 2 * M, F = T.frame;
  const pres = new pptxgen();
  // スライドの大きさは tokens.slide（px）。既定は 1280 x 720（16:9）。4:3 の指定がある場合は 960 x 720 にする
  pres.defineLayout({ name: "PD", width: W / 96, height: H / 96 });
  pres.layout = "PD";
  pres.title = o.title || "";
  pres.author = o.author || "";
  pres.theme = { headFontFace: T.font, bodyFontFace: T.font };
  pres.defineSlideMaster({ title: "BLANK", background: { color: T.color.bg }, objects: [] });

  const warnings = [];
  const pages = [];
  const deck = { pres, T, warnings, M, W, H, CW };
  const warn = (page, msg) => warnings.push({ page, message: msg });

  function wrapSlide(slide, pageNo) {
    const counter = {};
    const name = (role) => { counter[role] = (counter[role] || 0) + 1; return counter[role] === 1 ? role : `${role}#${counter[role]}`; };
    const S = { slide, pageNo, T, M, CW };

    /**
     * 文字を置く。role は tokens.type のキー（title / lead / heading / body / label / caption / note）。
     * 既定では 1 行に収まることを前提にし、収まらない見積もりのときは警告する。複数行を意図する場合は lines を指定する。
     */
    S.text = (content, r, opt = {}) => {
      const role = opt.role || "body";
      const size = opt.size || T.type[role] || T.type.body;
      const bold = opt.bold ?? ["title", "lead", "heading", "label"].includes(role);
      const color = opt.color || (role === "body" ? T.color.body : ["caption", "note"].includes(role) ? T.color.muted : T.color.ink);
      const plain = toPlain(content);
      const maxLines = opt.lines || plain.split("\n").length;
      const lh = opt.lineHeight || (maxLines > 1 ? 1.3 : 1.0);
      const est = Array.isArray(content) ? Math.max(plain.split("\n").length, Math.ceil(measure(content, size, bold) / r.w - 0.02)) : lineCount(plain, size, bold, r.w);
      if (size < T.type.min) warn(pageNo, `文字が ${size} pt で、下限 ${T.type.min} pt より小さい: 「${plain.slice(0, 24)}」`);
      if (est > maxLines) warn(pageNo, `${maxLines} 行の枠に対して ${est} 行になる見積もり（幅 ${Math.round(r.w)} px・${size} pt）: 「${plain.slice(0, 30)}」。文を短くするか、枠を広げるか、ページを分ける`);
      const needH = est > 1 || maxLines > 1 ? textHeight(Math.max(est, maxLines), size, lh) : Math.ceil(size * PT2PX * 1.17);
      if (needH > r.h + 2 && r.h > 0) warn(pageNo, `枠の高さ ${Math.round(r.h)} px に収まらない見積もり（必要 ${needH} px。複数行の高さは kit.textHeight(行数, pt) で求める）: 「${plain.slice(0, 30)}」`);
      if (est <= maxLines && maxLines === 1 && plain.length >= 6 && measure(plain, size, bold) > r.w * 0.96) warn(pageNo, `幅 ${Math.round(r.w)} px に対して余裕が 4% 未満の見積もり: 「${plain.slice(0, 30)}」。PowerPoint で改行される可能性がある。文を短くするか枠を広げる`);
      if (r.x < -0.5 || r.y < -0.5 || right(r) > W + 0.5 || bottom(r) > H + 0.5) warn(pageNo, `スライドの外に出ている: 「${plain.slice(0, 24)}」`);
      const base = {
        objectName: opt.name || name(role), isTextBox: true, x: px(r.x), y: px(r.y), w: px(r.w), h: px(r.h),
        fontFace: T.font, fontSize: size, bold, color, align: opt.align || "left", valign: opt.valign || (maxLines > 1 ? "top" : "middle"),
        margin: 0, fit: "none",
      };
      if (maxLines > 1 || opt.lineHeight) base.lineSpacingMultiple = lh;
      if (opt.charSpacing) base.charSpacing = opt.charSpacing;
      if (opt.italic) base.italic = true;
      if (opt.hyperlink) base.hyperlink = opt.hyperlink;
      slide.addText(richify(content, size, T.type.min), base);
      return r;
    };

    /** 角丸の矩形（枠・面）。文字は入れない。文字は S.text で同じ矩形に重ねる。 */
    S.box = (r, opt = {}) => {
      const radius = opt.radius ?? T.radius.box;
      const o2 = {
        objectName: opt.name || name(opt.role || "box"), x: px(r.x), y: px(r.y), w: px(r.w), h: px(r.h),
        fill: opt.fill ? { color: opt.fill } : { type: "none" },
        line: opt.line ? { color: opt.line, width: (opt.lineW ?? T.stroke.box) * 0.75, dashType: opt.dashed ? "dash" : "solid" } : { type: "none" },
      };
      if (radius > 0) o2.rectRadius = px(radius);
      slide.addShape(radius > 0 ? pres.shapes.ROUNDED_RECTANGLE : pres.shapes.RECTANGLE, o2);
      return r;
    };

    /** 役割の色（tokens.color.role）で、面と線を持つ領域を置く。 */
    S.region = (r, roleName, opt = {}) => {
      const c = T.color.role[roleName];
      return S.box(r, { fill: c.tint, line: c.main, lineW: T.stroke.region, radius: T.radius.region, role: `region-${roleName}`, ...opt });
    };

    /** 直線。arrow: true で終点に矢じりを付ける。 */
    S.line = (x1, y1, x2, y2, opt = {}) => {
      const o2 = {
        objectName: opt.name || name(opt.role || "line"), x: px(Math.min(x1, x2)), y: px(Math.min(y1, y2)),
        w: px(Math.abs(x2 - x1)), h: px(Math.abs(y2 - y1)), flipH: x2 < x1, flipV: y2 < y1,
        line: { color: opt.color || T.color.line, width: (opt.w ?? T.stroke.hair) * 0.75, dashType: opt.dashed ? "dash" : "solid", endArrowType: opt.arrow ? "triangle" : "none" },
      };
      slide.addShape(pres.shapes.LINE, o2);
    };

    /** 小見出し（本文領域の中の区分の名前）。枠で囲まない。戻り値は、見出しの下に内容を置く y 座標。 */
    S.label = (text, x, y, w, opt = {}) => {
      // 投影用（present）の 18 pt でも収まる高さにする（この資料で変更: 元は 26 px 固定）
      const lh = Math.max(26, Math.ceil(T.type.label * PT2PX * 1.17) + 1);
      S.text(text, rect(x, y, w, lh), { role: "label", name: name("label"), ...opt });
      return y + lh + (opt.gap ?? 10);
    };

    /** 番号の円 + 見出し（+ 補足）。同じページ・同じ列では間隔をそろえて繰り返す。戻り値は使った高さ。 */
    S.numbered = (n, head, x, y, w, opt = {}) => {
      const d = opt.diameter || 34, indent = opt.indent || 48;
      const color = opt.color || T.color.ink;
      slide.addShape(pres.shapes.OVAL, { objectName: name("num"), x: px(x), y: px(y), w: px(d), h: px(d), fill: { color }, line: { type: "none" } });
      S.text(String(n), rect(x, y, d, d), { role: "label", name: name("num-text"), color: "FFFFFF", align: "center" });
      S.text(head, rect(x + indent, y, w - indent, d), { role: "heading", name: name("head"), ...(opt.headColor ? { color: opt.headColor } : {}) });
      if (!opt.desc) return d;
      const lines = opt.descLines || 1;
      const dh = boxHeight(lines, T.type.body);
      S.text(opt.desc, rect(x + indent, y + d + 6, w - indent, dh), { role: "body", name: name("desc"), lines });
      return d + 6 + dh;
    };

    /** 状態・区分を示す小さなラベル（例: 「現在」「移行後」）。幅は文字数から計算する。戻り値は矩形。 */
    S.chip = (text, x, y, opt = {}) => {
      const size = opt.size || T.type.caption, h = opt.h || 24, padX = opt.padX || 12;
      const w = opt.w || Math.ceil(measure(text, size, true) + 2 * padX);
      const r = rect(opt.align === "center" ? x - w / 2 : x, y, w, h);
      const c = opt.role ? T.color.role[opt.role] : null;
      slide.addText(text, {
        objectName: name("chip"), isTextBox: true, x: px(r.x), y: px(r.y), w: px(w), h: px(h), shape: pres.shapes.ROUNDED_RECTANGLE, rectRadius: px(h / 2),
        fill: { color: opt.fill || (c ? (opt.solid ? c.main : c.tint) : T.color.hair) }, line: { type: "none" },
        fontFace: T.font, fontSize: size, bold: true, color: opt.color || (c ? (opt.solid ? "FFFFFF" : c.text) : T.color.ink), align: "center", valign: "middle", margin: 0,
      });
      return r;
    };

    /** 注記（※）。判断に影響する前提・未確定事項を、図の近くに 1〜2 行で置く。 */
    S.note = (text, x, y, w, opt = {}) => {
      const lines = opt.lines || 1, h = boxHeight(lines, T.type.note);
      S.text(text, rect(x, y, w, h), { role: "note", name: name("note"), lines, ...opt });
      return y + h;
    };

    /**
     * figkit が書き出した図を等倍で置く。(x, y) は図の座標の原点。
     * 図は外側に透明な余白 pad を持つため、その分を引いて置く。図の中の座標とスライドの座標が 1 対 1 で対応する。
     */
    S.figure = (fig, x, y, opt = {}) => {
      const buf = fs.readFileSync(fig.png);
      const { w, h } = pngSize(buf);
      const k = opt.scale || 1;
      const dw = w / fig.scale, dh = h / fig.scale;
      const dx = (dw - (fig.w + 2 * fig.pad)) / 2, dy = (dh - (fig.h + 2 * fig.pad)) / 2;
      if (x < -0.5 || y < -0.5 || x + fig.w * k > W + 0.5 || y + fig.h * k > H + 0.5) warn(pageNo, `図 ${fig.name} がスライドの外に出ている`);
      if (Math.abs(dx) > 1.5 || Math.abs(dy) > 1.5) warn(pageNo, `図 ${fig.name} の書き出し範囲が、図の寸法（${fig.w} x ${fig.h}）より ${Math.round(2 * dx)} x ${Math.round(2 * dy)} px 大きい。図の要素（矢じり・線・文字）が図の範囲の外に出ており、スライド上の位置が数 px ずれる。要素を図の範囲の内側（端から 4 px 以上）に収める`);
      if (k < 0.999) warn(pageNo, `図 ${fig.name} を ${k} 倍に縮小している。図の中の文字が小さくなるため、図をスライドの寸法で作り直す`);
      slide.addImage({
        objectName: opt.name || name("figure"), data: "image/png;base64," + buf.toString("base64"),
        x: px(x - (fig.pad + dx) * k), y: px(y - (fig.pad + dy) * k), w: px(dw * k), h: px(dh * k), altText: opt.alt || fig.alt || fig.name,
      });
      return rect(x, y, fig.w * k, fig.h * k);
    };

    /**
     * 画像（PNG / JPEG）を、縦横比を変えずに領域 r の中に置く。
     * opt.visible に visibleBox() の結果を渡すと、透明な余白を除いた「見える範囲」を r に合わせる（ロゴ向け）。
     */
    S.image = (file, r, opt = {}) => {
      const { w: iw, h: ih } = imageSize(file);
      const v = opt.visible || { x0: 0, y0: 0, x1: 1, y1: 1 };
      const vw = iw * (v.x1 - v.x0), vh = ih * (v.y1 - v.y0);
      const k = Math.min(r.w / vw, r.h / vh);
      const ax = opt.align === "left" ? 0 : opt.align === "right" ? 1 : 0.5;
      const ay = opt.valign === "top" ? 0 : opt.valign === "bottom" ? 1 : 0.5;
      const vx = r.x + (r.w - vw * k) * ax, vy = r.y + (r.h - vh * k) * ay;
      const out = rect(vx - iw * v.x0 * k, vy - ih * v.y0 * k, iw * k, ih * k);
      const dpi = iw / (out.w / 96);
      if (dpi < 150) warn(pageNo, `画像の解像度が不足している（${Math.round(dpi)} dpi）: ${file}`);
      slide.addImage({ objectName: opt.name || name(opt.role || "image"), path: file, x: px(out.x), y: px(out.y), w: px(out.w), h: px(out.h), altText: opt.alt || "" });
      if (opt.frame) S.box(out, { line: T.color.line, lineW: T.stroke.hair, radius: 0, role: "image-frame" });
      return rect(vx, vy, vw * k, vh * k);
    };

    /**
     * 比較表。縦の罫線は引かず、行の下の細い線だけで区切る。
     * rowsData: 文字列の 2 次元配列（1 行目は見出し）。opt.colW: 列幅（px）の配列。opt.highlightCol: 強調する列。
     * opt.totalRow: 最後の行を合計として、上に区切りの線を引き太字にする。
     * opt.header: false にすると、1 行目を見出し行として扱わない。opt.strong: "values" にすると、項目名ではなく値の列を太字・濃色にする。
     */
    S.table = (rowsData, r, opt = {}) => {
      const n = rowsData[0].length;
      const colW = opt.colW || Array(n).fill(r.w / n);
      const rowH = opt.rowH || Math.floor(r.h / rowsData.length);
      const size = opt.size || T.type.body;
      const hl = opt.highlightCol, hc = T.color.role[opt.highlightRole || "primary"];
      const last = rowsData.length - 1;
      const tableRows = rowsData.map((row, ri) => row.map((cell, ci) => {
        const head = opt.header !== false && ri === 0, isHl = ci === hl, total = !!opt.totalRow && ri === last, beforeTotal = !!opt.totalRow && ri === last - 1;
        const strongValue = opt.strong === "values" && ci > 0 && !head;   // 値の列を強調する（項目名より値が主役の表）
        const txt = toPlain(cell);
        if (lineCount(txt, size, head || isHl, colW[ci] - 24) > (opt.cellLines || 1)) warn(pageNo, `表のセルが ${opt.cellLines || 1} 行に収まらない見積もり: 「${txt.slice(0, 20)}」`);
        return {
          text: richify(cell, size, T.type.min),
          options: {
            fontFace: T.font, fontSize: size, bold: opt.strong === "values" ? head || strongValue || isHl || total : head || ci === 0 || isHl || total,
            color: isHl ? hc.text : head || total || strongValue || (ci === 0 && opt.strong !== "values") ? T.color.ink : T.color.body,
            align: ci === 0 ? "left" : opt.align || "center", valign: "middle", margin: [0, px(12), 0, px(12)], // 表のセルの余白の単位は inch
            fill: isHl ? { color: hc.tint } : { color: T.color.bg },
            border: [{ type: "none" }, { type: "none" }, { type: "solid", color: head || beforeTotal ? T.color.ink : T.color.hair, pt: head ? 1.5 : beforeTotal ? 1 : 0.75 }, { type: "none" }],
          },
        };
      }));
      slide.addTable(tableRows, { objectName: opt.name || name("table"), x: px(r.x), y: px(r.y), w: px(r.w), colW: colW.map(px), rowH: px(rowH) });
      return rect(r.x, r.y, r.w, rowH * rowsData.length);
    };

    /**
     * 大きな数値 + 単位 + 説明。数値を主役にするときに、枠で囲まずに置く。戻り値は使った高さ。
     * 例: S.stat("60", "%", "HelpMate だけで解決（412 件中 247 件）", rect, { role: "primary" })
     * opt.prefix: 数値の前に置く小さな文字（「約」「月」など）。opt.size: 数値の大きさ（pt）。opt.labelLines: 説明の行数。
     */
    S.stat = (value, unit, label, r, opt = {}) => {
      const vs = opt.size || T.type.stat || Math.round(T.type.title * 1.6), us = opt.unitSize || T.type.heading;
      const color = opt.color || (opt.role ? T.color.role[opt.role].text : T.color.ink);
      const vh = Math.round(vs * PT2PX * 1.2);
      const runs = [];
      // 数値と単位の間に空白を入れない（「412件」のような本文の表記とそろえる）。空白が必要な場合は opt.gap: true
      const sp = opt.gap ? " " : "";
      if (opt.prefix) runs.push({ text: opt.prefix + sp, options: { fontSize: us, bold: true, color } });
      runs.push({ text: String(value), options: { fontSize: vs, bold: true, color } });
      if (unit) runs.push({ text: sp + unit, options: { fontSize: us, bold: true, color } });
      const est = measure(String(value), vs, true) + measure((opt.prefix || "") + (unit || "") + "  ", us, true);
      if (est > r.w) warn(pageNo, `数値「${value}${unit || ""}」が幅 ${Math.round(r.w)} px に収まらない見積もり`);
      slide.addText(runs, { objectName: name("stat"), isTextBox: true, x: px(r.x), y: px(r.y), w: px(r.w), h: px(vh), fontFace: T.font, align: opt.align || "left", valign: "bottom", margin: 0, fit: "none" });
      if (!label) return vh;
      const lines = opt.labelLines || 1, lh = boxHeight(lines, T.type.body);
      S.text(label, rect(r.x, r.y + vh + 6, r.w, lh), { role: "body", name: name("stat-label"), lines, align: opt.align || "left" });
      return vh + 6 + lh;
    };

    /**
     * グラフ（PowerPoint のグラフとして編集できる）。凡例・目盛線・数値軸は既定で消し、値を棒や点に直接表示する。
     * kind: "bar"（縦棒）/ "barh"（横棒）/ "line" / "stack"（積み上げ縦棒）
     * series: [{ name, labels: [...], values: [...] }]
     * opt.highlight: 強調する項目の番号（1 系列の棒グラフ）。それ以外は灰色にする。
     * opt.soft: 淡い色にする項目の番号の配列（試算・見込みなど、実績と区別する値）。
     * opt.colors: 項目（1 系列）または系列ごとの色を直接指定する。
     * opt.format: 値の表示形式（Excel の書式。例: "0.0"、'0.0"%"'）。値のラベルは短くする。
     * opt.points: 値を表示する項目の番号の配列（折れ線で、最初・最後・最大など要点だけに値を付ける場合）。指定すると、値を文字として置く。
     * opt.valMin / opt.valMax / opt.valAxis（数値軸を表示）/ opt.grid（目盛線）/ opt.legend / opt.size（値の文字の大きさ）
     *
     * 戻り値: { x, y, w, h, plot, band, cx(i), vy(v) }。cx(i) は項目 i の中心の x 座標、vy(v) は値 v の y 座標（横棒では逆）。
     * 施策の開始時期などの注記を、グラフ上の位置に置くときに使う（例: S.line(c.cx(6) - c.band / 2, c.plot.y, c.cx(6) - c.band / 2, c.plot.y + c.plot.h, { dashed: true })）。
     * opt.extra: pptxgenjs の addChart に渡すオプション（上の指定を上書きする）。
     *
     * 項目名は、グラフの軸ラベルではなく文字として置く（確認用のレンダリングと PDF で、数字と日本語の間に空白が入るのを避ける）。
     * そのため、グラフの描画領域を固定している。項目名を PowerPoint 上で変える場合は、文字のほうを直す。
     * opt.catLabels: "native" にすると、グラフの軸ラベルを使う。
     */
    S.chart = (kind, series, r, opt = {}) => {
      const rc = T.color.role[opt.role || "primary"];
      const hc = rc.main, soft = rc.soft || tint(rc.main, 0.55);
      const single = series.length === 1;
      const labels = series[0].labels, n = labels.length;
      let colors = opt.colors;
      if (!colors) {
        if (single && kind !== "line" && (opt.highlight != null || opt.soft)) {
          colors = series[0].values.map((_, i) => ((opt.soft || []).includes(i) ? soft : opt.highlight == null || i === opt.highlight ? hc : T.color.line));
        } else colors = single ? [hc] : [hc, T.color.off, T.color.role.secondary.main, T.color.role.warn.main].slice(0, series.length);
      }
      const type = kind === "line" ? pres.charts.LINE : pres.charts.BAR;
      const vfs = opt.size || T.type.label, cfs = opt.catSize || T.type.caption;
      const pointLabels = Array.isArray(opt.points) ? opt.points : null;
      const showValue = opt.showValue !== false && !pointLabels, legend = !single && opt.legend !== false;
      // 数値軸の範囲を明示する（グラフ上の座標を計算できるようにする）
      const totals = kind === "stack" ? labels.map((_, i) => series.reduce((a2, sr) => a2 + (sr.values[i] || 0), 0)) : series.flatMap((sr) => sr.values);
      const niceMax = (v0) => { const p10 = Math.pow(10, Math.floor(Math.log10(v0))); const m = v0 / p10; const k = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((q) => m <= q); return k * p10; };
      const vMin = opt.valMin ?? 0, vMax = opt.valMax ?? niceMax(Math.max(...totals) * (kind === "stack" ? 1.0 : 1.12));
      const textCats = opt.catLabels !== "native";
      const catLines = Math.max(...labels.map((l) => String(l).split("\n").length));
      // 描画領域（px）。値のラベル・項目名・数値軸の分を空ける
      // 数値軸を表示しない場合、描画領域の左右は枠いっぱいにする（項目軸の線が、ほかの要素の左端・右端とそろう）
      let padL = opt.valAxis ? 52 : 0, padR = 0, padT = ((showValue || pointLabels) && kind !== "stack" ? Math.round(vfs * PT2PX * 1.9) : 10) + (legend ? 30 : 0), padB = 10;
      const catH = catLines > 1 ? textHeight(catLines, cfs) : Math.round(cfs * PT2PX * 1.35);
      if (kind === "barh") {
        padL = Math.ceil(Math.max(...labels.map((l) => measure(String(l), cfs))) * 1.08) + 20;
        padR = showValue ? Math.round(vfs * PT2PX * 3.6) : 8; padT = legend ? 34 : 6; padB = 6;
      } else if (textCats) padB = catH + 14;
      const plot = rect(r.x + padL, r.y + padT, r.w - padL - padR, r.h - padT - padB);
      const o2 = {
        objectName: opt.name || name("chart"), x: px(r.x), y: px(r.y), w: px(r.w), h: px(r.h),
        chartColors: colors, showLegend: legend, legendPos: "t", legendFontFace: T.font, legendFontSize: cfs, legendColor: T.color.body,
        showTitle: false, showValue, dataLabelFontFace: T.font, dataLabelFontSize: vfs, dataLabelColor: T.color.text,
        dataLabelFormatCode: opt.format || "General", dataLabelFontBold: true,
        catAxisLabelFontFace: T.font, catAxisLabelFontSize: cfs, catAxisLabelColor: T.color.body, catAxisLineShow: true, catAxisMajorTickMark: "none",
        valAxisHidden: opt.valAxis !== true, valAxisLabelFontFace: T.font, valAxisLabelFontSize: cfs, valAxisLabelColor: T.color.muted, valAxisLineShow: false,
        valGridLine: opt.grid ? { color: T.color.hair, size: 0.75 } : { style: "none" }, catGridLine: { style: "none" },
      };
      if (textCats) {
        o2.catAxisLabelPos = "none";
        o2.layout = { x: (plot.x - r.x) / r.w, y: (plot.y - r.y) / r.h, w: plot.w / r.w, h: plot.h / r.h };
      }
      if (kind !== "line") {
        o2.barDir = kind === "barh" ? "bar" : "col";
        o2.barGapWidthPct = opt.gapPct ?? 60;
        o2.dataLabelPosition = kind === "stack" ? "ctr" : "outEnd";
        if (kind === "stack") { o2.barGrouping = "stacked"; o2.dataLabelColor = "FFFFFF"; }
        if (kind === "barh") o2.catAxisOrientation = "maxMin";
      } else {
        o2.lineSize = 2.5; o2.lineDataSymbolSize = 7; o2.dataLabelPosition = "t";
      }
      o2.valAxisMinVal = vMin;
      o2.valAxisMaxVal = vMax;
      slide.addChart(type, series, { ...o2, ...(opt.extra || {}) });
      const band = (kind === "barh" ? plot.h : plot.w) / n;
      const cxi = (i) => (kind === "barh" ? plot.y : plot.x) + (i + 0.5) * band;
      const vy = (v0) => (kind === "barh" ? plot.x + (plot.w * (v0 - vMin)) / (vMax - vMin) : plot.y + plot.h * (1 - (v0 - vMin) / (vMax - vMin)));
      if (pointLabels && textCats) {
        const fmt = opt.pointFormat || ((v0) => String(v0));
        const lh2 = Math.round(vfs * PT2PX * 1.3);
        pointLabels.forEach((i) => {
          const v0 = series[0].values[i], txt = fmt(v0);
          const tw = Math.ceil(measure(txt, vfs, true) * 1.08) + 8;
          if (kind === "barh") {   // 棒の右に置く
            S.text(txt, rect(vy(v0) + 8, cxi(i) - lh2 / 2, tw, lh2), { role: "label", name: name("chart-val"), size: vfs, color: T.color.text });
          } else {
            // 点・棒の上に置く。折れ線では、線と重ならない側に寄せる（下がる途中は右上、上がる途中は左上、谷は下）
            const vals = series[0].values, prev = vals[i - 1], next = vals[i + 1];
            let x0 = cxi(i) - tw / 2, y0 = vy(v0) - lh2 - 8;
            if (kind === "line" && prev != null && next != null) {
              if (prev > v0 && next > v0) y0 = vy(v0) + 10;                 // 谷
              else if (prev > v0 && next <= v0) x0 = cxi(i) - 2;            // 下がる途中 → 右上
              else if (prev < v0 && next >= v0) x0 = cxi(i) - tw + 2;       // 上がる途中 → 左上
            }
            x0 = Math.min(Math.max(x0, M), W - M - tw);                     // 本文領域の外に出さない
            S.text(txt, rect(x0, y0, tw, lh2), { role: "label", name: name("chart-val"), size: vfs, color: T.color.text, align: "center" });
          }
        });
      }
      return { ...r, plot, band, cx: cxi, vy };
    };

    /** 発表者ノート。スライドから外した補足・口頭で説明する内容を書く。 */
    S.notes = (text) => slide.addNotes(Array.isArray(text) ? text.join("\n") : text);

    S.name = name;
    return S;
  }

  /**
   * 表紙。ロゴ・資料名・日付だけを、まとまりとして縦横の中央に置く。
   * logo: figkit.loadLogo の戻り値。logoW は見える範囲の幅（px）。
   * logos: ロゴを複数並べる場合の配列。logoH は文字の帯の高さ（px。既定 44）、logoJoin は間に置く記号（例: "×"）。
   * title が長い場合は "\n" で 2 行にする（1 行は全角 25 字前後まで）。 by: 作成部署・宛先（日付の下に 1 行）。
   */
  deck.cover = (c) => {
    const slide = pres.addSlide({ masterName: "BLANK" });
    const pageNo = pages.length + 1;
    pages.push({ slide, pageNo, showPage: false });
    const S = wrapSlide(slide, pageNo);
    const name_ = S.name;
    const tSize = c.logo || c.logos ? T.type.title : T.type.title + 8;
    const tLines = String(c.title).split("\n").length;     // 長い資料名は "\n" で 2 行にする（1 行は全角 25 字前後まで）
    const titleH = tLines > 1 ? textHeight(tLines, tSize, 1.25) : Math.round(tSize * PT2PX * 1.4), dateH = 28, gapLogo = 56, gapDate = 8;
    let logoH = 0, logoW = c.logoW || 560, v = null;
    const logos = c.logos || null;                         // 複数のロゴを横に並べる（文字の帯の高さ logoH をそろえる）
    const bandH = c.logoH || 44, logoGap = c.logoGap ?? 64;
    let logoBoxes = [];
    if (logos) {
      logoBoxes = logos.map((lg) => {
        const b = lg.body || lg.visible || visibleBox(lg.png);
        const { w: iw, h: ih } = imageSize(lg.png);
        return { lg, b, w: (bandH * iw * (b.x1 - b.x0)) / (ih * (b.y1 - b.y0)) };
      });
      logoH = bandH * 1.6;                                 // 帯の上下に伸びる字形の分を含めた高さ
    } else if (c.logo) {
      v = c.logo.visible || visibleBox(c.logo.png);
      const { w: iw, h: ih } = imageSize(c.logo.png);
      logoH = (logoW * (ih * (v.y1 - v.y0))) / (iw * (v.x1 - v.x0));
    }
    const hasLogo = !!(logos || c.logo);
    const subH = c.subtitle ? 32 : 0;
    const block = (hasLogo ? logoH + gapLogo : 0) + titleH + (c.subtitle ? 8 + subH : 0) + (c.date ? gapDate + dateH : 0);
    let y = (H - block) / 2;
    if (logos) {
      const total = logoBoxes.reduce((a2, b2) => a2 + b2.w, 0) + logoGap * (logoBoxes.length - 1);
      let x = (W - total) / 2;
      const by = y + (logoH - bandH) / 2;
      logoBoxes.forEach((it, i) => {
        S.image(it.lg.png, rect(x, by, it.w, bandH), { visible: it.b, role: "cover-logo", alt: c.logoAlt || "ロゴ" });
        x += it.w;
        if (i < logoBoxes.length - 1) {
          if (c.logoJoin) S.text(c.logoJoin, rect(x, by, logoGap, bandH), { role: "heading", name: name_("cover-join"), align: "center", color: T.color.muted });
          x += logoGap;
        }
      });
      y += logoH + gapLogo;
    } else if (c.logo) {
      S.image(c.logo.png, rect((W - logoW) / 2, y, logoW, logoH), { visible: v, role: "cover-logo", alt: c.logoAlt || "ロゴ" });
      y += logoH + gapLogo;
    }
    S.text(c.title, rect(M, y, CW, titleH), { role: "title", name: "cover-title", align: "center", charSpacing: 2, size: tSize, valign: "middle", ...(tLines > 1 ? { lines: tLines, lineHeight: 1.25 } : {}) });
    y += titleH;
    if (c.subtitle) { S.text(c.subtitle, rect(M, y + 8, CW, subH), { role: "heading", name: "cover-subtitle", align: "center", bold: false, color: T.color.body }); y += 8 + subH; }
    if (c.date) { S.text(c.date, rect(M, y + gapDate, CW, dateH), { role: "caption", name: "cover-date", align: "center", charSpacing: 1 }); y += gapDate + dateH; }
    if (c.by) S.text(c.by, rect(M, y + 4, CW, dateH), { role: "caption", name: "cover-by", align: "center" });   // 作成部署・宛先など
    if (c.notes) S.notes(c.notes);
    return S;
  };

  /**
   * 内容のページ。共通の枠（進行表示・タイトル・結論・ページ番号）を置き、本文領域 S.area を返す。
   * @param {string} c.title        ページの要点を言い切る文（報告・提案資料）。1 行に収める
   * @param {number} [c.no]         タイトルの番号
   * @param {number} [c.nav]        進行表示で強調する章の番号（0 始まり）
   * @param {string} [c.conclusion] ページ下部の結論。タイトルと同じ文を繰り返さない。不要なページでは省略する
   * @param {string|string[]} [c.notes]
   */
  deck.content = (c) => {
    const slide = pres.addSlide({ masterName: "BLANK" });
    const pageNo = pages.length + 1;
    pages.push({ slide, pageNo, showPage: o.pageNumbers !== false });
    const S = wrapSlide(slide, pageNo);

    // 進行表示（右上）
    if (o.nav && o.nav.length && c.nav != null) {
      const size = T.type.nav, padX = 12, link = 14;
      const widths = o.nav.map((s) => Math.ceil(measure(s, size, true) + 2 * padX));
      let x = W - M - widths.reduce((a, b) => a + b, 0) - link * (o.nav.length - 1);
      o.nav.forEach((s, i) => {
        const on = i === c.nav;
        slide.addText(s, {
          objectName: `nav#${i + 1}`, isTextBox: true, x: px(x), y: px(F.navY), w: px(widths[i]), h: px(F.navH), shape: pres.shapes.ROUNDED_RECTANGLE, rectRadius: px(F.navH / 2),
          fill: { color: on ? T.color.ink : T.color.bg }, line: { color: on ? T.color.ink : T.color.hair, width: 0.75 },
          fontFace: T.font, fontSize: size, bold: on, color: on ? "FFFFFF" : T.color.muted, align: "center", valign: "middle", margin: 0,   // 無効状態も読める濃さにする（塗りの有無で現在地を示す）
        });
        x += widths[i];
        if (i < o.nav.length - 1) {
          slide.addShape(pres.shapes.LINE, { objectName: `nav-link#${i + 1}`, x: px(x + 1), y: px(F.navY + F.navH / 2), w: px(link - 2), h: 0, line: { color: T.color.line, width: 0.75 } });
          x += link;
        }
      });
    }

    // タイトル
    let tx = M;
    if (c.no != null) {
      const by = F.titleY + (F.titleH - F.badgeH) / 2;
      slide.addShape(pres.shapes.ROUNDED_RECTANGLE, { objectName: "title-no", x: px(M), y: px(by), w: px(F.badgeW), h: px(F.badgeH), fill: { color: T.color.ink }, rectRadius: px(T.radius.badge), line: { type: "none" } });
      S.text(String(c.no), rect(M, by, F.badgeW, F.badgeH), { role: "heading", name: "title-no-text", color: "FFFFFF", align: "center" });
      tx = M + F.badgeW + F.badgeGap;
    }
    const tw = W - M - tx;
    S.titleX = tx;      // タイトルの文字の左端
    if (measure(c.title, T.type.title, true) > tw * 0.96) warn(pageNo, `タイトルが 1 行に収まらない、または余裕が 4% 未満の見積もり（${Math.round(measure(c.title, T.type.title, true))} px / ${Math.round(tw)} px）: 「${c.title}」。文を短くする`);
    slide.addText(richify(c.title, T.type.title, T.type.min), { objectName: "title", isTextBox: true, x: px(tx), y: px(F.titleY), w: px(tw), h: px(F.titleH), fontFace: T.font, fontSize: T.type.title, bold: true, color: T.color.ink, align: "left", valign: "middle", margin: 0, fit: "none" });

    // 結論
    const hasConcl = !!c.conclusion;
    if (hasConcl) {
      slide.addShape(pres.shapes.LINE, { objectName: "concl-rule", x: px(M), y: px(F.ruleY), w: px(CW), h: 0, line: { color: T.color.ink, width: T.stroke.rule * 0.75 } });
      const ly = F.conclY + (F.conclH - F.conclLabelH) / 2;
      const label = o.conclusionLabel || "結論";
      const lw = Math.max(F.conclLabelW, Math.ceil(measure(label, T.type.caption - 1, true) + 28));
      slide.addText(label, {
        objectName: "concl-label", isTextBox: true, x: px(M), y: px(ly), w: px(lw), h: px(F.conclLabelH), shape: pres.shapes.RECTANGLE, fill: { color: T.color.ink }, line: { type: "none" },
        fontFace: T.font, fontSize: T.type.caption - 1, bold: true, color: "FFFFFF", align: "center", valign: "middle", margin: 0, charSpacing: 2,
      });
      const cxl = M + lw + F.conclGap;
      S.conclX = cxl;   // 結論の文の左端（ほかの要素をそろえる場合に使う）
      if (lineCount(c.conclusion, T.type.lead, true, W - M - cxl) > 1) warn(pageNo, `結論が 1 行に収まらない見積もり: 「${c.conclusion}」`);
      slide.addText(c.conclusion, { objectName: "concl", isTextBox: true, x: px(cxl), y: px(F.conclY), w: px(W - M - cxl), h: px(F.conclH), fontFace: T.font, fontSize: T.type.lead, bold: true, color: T.color.ink, valign: "middle", margin: 0, fit: "none" });
    }

    S.area = rect(M, F.bodyTop, CW, (hasConcl ? F.bodyBottomWithConcl : F.bodyBottom) - F.bodyTop);
    if (c.notes) S.notes(c.notes);
    return S;
  };

  /** 章扉。10 ページを超える資料で、章の切り替わりを示す場合だけ使う。 */
  deck.section = (c) => {
    const slide = pres.addSlide({ masterName: "BLANK" });
    const pageNo = pages.length + 1;
    pages.push({ slide, pageNo, showPage: o.pageNumbers !== false });
    const S = wrapSlide(slide, pageNo);
    S.text(c.title, rect(M, H / 2 - 40, CW, 56), { role: "title", name: "section-title", size: T.type.title + 6 });
    if (c.lead) S.text(c.lead, rect(M, H / 2 + 24, CW, 32), { role: "heading", name: "section-lead", bold: false, color: T.color.body });
    return S;
  };

  /**
   * 短い主張だけのページ（図にする関係性がない主張、締めくくりの行動の依頼など）。大きな文字で 1〜3 行を、縦の中央に置く。
   * @param {string} c.title  主張。改行は "\n"
   * @param {string} [c.lead] 補足の 1〜2 行
   * @param {number} [c.nav]  進行表示で強調する章の番号
   */
  deck.statement = (c) => {
    const slide = pres.addSlide({ masterName: "BLANK" });
    const pageNo = pages.length + 1;
    pages.push({ slide, pageNo, showPage: o.pageNumbers !== false });
    const S = wrapSlide(slide, pageNo);
    const size = c.size || T.type.title + 8, lines = String(c.title).split("\n").length;
    const th = textHeight(lines, size, 1.25), leadLines = c.lead ? String(c.lead).split("\n").length : 0;
    const lh = leadLines ? textHeight(leadLines, T.type.lead, 1.3) : 0;
    const block = th + (leadLines ? 28 + lh : 0);
    const y = (H - block) / 2;
    S.text(c.title, rect(M, y, CW, th), { role: "title", name: "statement", size, lines, lineHeight: 1.25, align: c.align || "left", valign: "middle" });
    if (leadLines) S.text(c.lead, rect(M, y + th + 28, CW, lh), { role: "lead", name: "statement-lead", bold: false, color: T.color.body, lines: leadLines, align: c.align || "left" });
    S.area = rect(M, y + block + 40, CW, F.bodyBottom - (y + block + 40));
    if (c.notes) S.notes(c.notes);
    return S;
  };

  /** 書き出す。ページ番号は総ページ数が決まるここで置く。戻り値は { file, pages, warnings }。 */
  deck.save = async (file) => {
    const total = pages.length;
    for (const p of pages) {
      if (!p.showPage) continue;
      p.slide.addText(`${p.pageNo} / ${total}`, {
        objectName: "page-no", isTextBox: true, x: px(W - M - 100), y: px(F.pageY), w: px(100), h: px(F.pageH),
        fontFace: T.font, fontSize: T.type.page, bold: true, color: T.color.muted, align: "right", valign: "middle", margin: 0,
      });
    }
    await pres.writeFile({ fileName: file });
    await patchCharts(file);
    const result = { file, pages: total, warnings };
    console.log(JSON.stringify(result, null, 2));
    return result;
  };

  return deck;
}

/** 色を白に近づける（ratio = 白の割合 0〜1）。 */
function tint(hex, ratio) {
  const c = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return c.map((v) => Math.round(v + (255 - v) * ratio).toString(16).padStart(2, "0")).join("").toUpperCase();
}

/**
 * 書き出した .pptx を補正して書き直す。
 *  - ZIP からフォルダの項目を除く（pptxgenjs はフォルダの項目を書く。フォルダの項目があると、クラウドのサービスで開けない・共同編集できないことがある）。
 *  - グラフの文字に日本語用のフォント（ea）の指定を追加する（pptxgenjs は欧文用の latin だけを書くため、日本語が別のフォントになる）。
 *  - グラフの値のラベルを折り返さない設定にする（単位付きのラベルが 2 行に分かれるのを防ぐ）。
 */
async function patchCharts(file) {
  let JSZip;
  try { JSZip = require("jszip"); } catch (_) { return; }
  const zip = await JSZip.loadAsync(fs.readFileSync(file));
  const out = new JSZip();
  for (const n of Object.keys(zip.files)) {
    if (zip.files[n].dir) continue;
    if (/^ppt\/charts\/chart\d+\.xml$/.test(n)) {
      let xml = await zip.file(n).async("string");
      xml = xml.replace(/<a:latin typeface="([^"]+)"([^>]*)\/>(?!<a:ea)/g, '<a:latin typeface="$1"$2/><a:ea typeface="$1"/><a:cs typeface="$1"/>');
      xml = xml.replace(/<c:dLbls>[\s\S]*?<\/c:dLbls>/g, (m) => m.replace(/<a:bodyPr\/>/g, '<a:bodyPr wrap="none"/>'));
      out.file(n, xml, { createFolders: false });
    } else out.file(n, await zip.file(n).async("nodebuffer"), { createFolders: false });
  }
  fs.writeFileSync(file, await out.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
}

module.exports = { richify, createDeck, px, PT2PX, rect, right, bottom, cx, cy, inset, cols, rows, split, centerIn, measure, lineCount, textHeight, imageSize, visibleBox, bodyBox, bleedPng, tint };
