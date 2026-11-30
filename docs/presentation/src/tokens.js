// デザイントークン。この資料で使う寸法・色・文字の大きさは、すべてここで定義する。
// build.js・図解（figkit）・スライド（deckkit）は、この値だけを参照する。数値をページごとに直接書かない。
// 単位: 座標と寸法は px（スライドは 1280 x 720 px。96 px = 1 inch）。文字の大きさは pt。色は # なしの 6 桁の 16 進数。

// 利用環境で文字の大きさの組を選ぶ。
//   read    : 手元の画面や印刷で読む資料（PDF 配布・事前共有）。本文 14 pt。
//   present : 会議室で投影する、またはタブレットで見せながら説明する資料。本文 18 pt。情報量は read より少なくする。
// 設定はここだけ（justfile はこの値を読む）。
const TYPE = {
  read: { stat: 42, title: 26, lead: 18, heading: 16, body: 14, label: 14, caption: 12, note: 10.5, nav: 10, page: 10, min: 10.5 },
  present: { stat: 48, title: 30, lead: 22, heading: 20, body: 18, label: 18, caption: 14, note: 12, nav: 12, page: 12, min: 12 },
};
const MODE = "present";

module.exports = {
  mode: MODE,
  slide: { w: 1280, h: 720 },   // 16:9。4:3 の指定がある場合は { w: 960, h: 720 }（左右のマージンと共通枠はそのまま使える）

  // フォントは 1 種類。太さは通常と太字の 2 段階だけを使う。
  // macOS で作成・閲覧する資料: "Hiragino Kaku Gothic ProN"（確認用のレンダリングと PowerPoint で同じ W3 / W6 になる）
  // Windows で閲覧する資料: "Yu Gothic" または "Meiryo"
  font: "Hiragino Kaku Gothic ProN",
  type: TYPE[MODE],

  // 色は役割で定義する。同じ意味には同じ色を使う。
  // 値は Flow Design（ISSEI51/flow-design、コミット 337a53a）の docs/web/tokens.md から取った。
  //   foreground #202020 / muted-foreground #6e6e6e / border #e5e5e5 / border-strong #8a8a8a / muted #f5f5f5
  //   chart-1 #2563eb / chart-2 #134e4a / chart-3 #d0620c / chart-4 #4c1d95
  color: {
    bg: "FFFFFF",
    ink: "202020",      // タイトル・見出し・構造を示す線（Flow Design の foreground）
    text: "202020",     // 図形内の文字
    body: "202020",     // 本文
    muted: "6E6E6E",    // 補足・ページ番号（muted-foreground）
    line: "8A8A8A",     // 識別に必要な線（border-strong）
    hair: "E5E5E5",     // 区切りの細い線（border）
    surface: "F5F5F5",  // 中立の面（muted）
    off: "8A8A8A",
    // 意味の色。資料全体で固定する（src/plan.md の「色の意味」）
    exp: "2563EB",      // 実験値（chart-1）
    model: "D0620C",    // 重み付きモデル（chart-3）
    uniform: "6E6E6E",  // 均等モデル（先行研究の仮定）。破線で描く
    role: {
      // 主体ごとの色（main = 線と強調文字、tint = 面、text = tint の上に置く文字）
      primary: { main: "2563EB", tint: "EEF3FD", text: "1D4ED8" },   // 実験値
      model: { main: "D0620C", tint: "FBF0E7", text: "A64E0A" },     // 重み付きモデル
      finder: { main: "134E4A", tint: "E8F0EF", text: "134E4A" },    // マイナー A（発見者）
      big: { main: "4C1D95", tint: "F1ECF8", text: "4C1D95" },       // マイナー B（計算能力 40%）
      neutral: { main: "202020", tint: "F5F5F5", text: "202020" },   // 中立
      other: { main: "8A8A8A", tint: "F5F5F5", text: "4A4A4A" },     // マイナー C・D・E
      warn: { main: "B45309", tint: "FDF3E7", text: "92400E" },
      ok: { main: "15803D", tint: "EAF5EE", text: "15803D" },
      secondary: { main: "4C1D95", tint: "F1ECF8", text: "4C1D95" },
    },
  },

  // 余白は 8 px の倍数を基本にする。
  space: { xs: 4, s: 8, m: 16, l: 24, xl: 40, xxl: 56 },
  margin: { x: 56 },                 // 左右のページマージン（全ページ共通）
  gap: { col2: 40, col3: 32, col4: 24 },

  // 線の太さと角丸。同じ役割の図形には同じ値を使う。
  stroke: { region: 2, box: 1.5, arrow: 2.5, sub: 2, hair: 0.75, rule: 1.5 },
  radius: { region: 16, box: 12, chip: 11, badge: 4 },   // Flow Design の柔らかな角丸（スライドの大きさに合わせて調整）
  arrow: { head: 8, subHead: 6 },

  // ページの共通枠（y 座標）。全ページで同じ位置に置く。
  frame: {
    navY: 24, navH: 22,
    titleY: 56, titleH: 54, badgeW: 36, badgeH: 34, badgeGap: 12, // 番号 36 + 間隔 12 = 48。番号付き項目の字下げ（48）と同じ左端になる
    bodyTop: 132,                    // 本文領域の上端
    ruleY: 622,                      // 結論の水平線
    conclY: 628, conclH: 42, conclLabelW: 54, conclLabelH: 26, conclGap: 18,
    bodyBottomWithConcl: 598,        // 結論を置くページの本文領域の下端
    bodyBottom: 656,                 // 結論を置かないページの本文領域の下端
    pageY: 680, pageH: 20,
  },
};
