/**
 * Songsterr の SVG ベクターパス (<path data-notes-measure="...">) から
 * フレット数字 (0〜24) およびデッドノート (X) をローカルで認識する軽量 OCR エンジン。
 *
 * 外部通信・API アクセスは一切行わず、画面上にすでに描画されている SVG パス形状のみを解析する。
 */

export interface RecognizedPathGlyph {
  /** SVG ローカル座標での中心 X, Y */
  localX: number;
  localY: number;
  width: number;
  height: number;
  char: string; // '0'..'9' | 'X'
  score: number;
}

interface SubpathInfo {
  d: string;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
  area: number;
}

interface GlyphGroup {
  subpaths: SubpathInfo[];
  outer: SubpathInfo;
  holes: SubpathInfo[];
  combinedD: string;
}

// ユーザー提供の Songsterr 実 SVG グリフ形状 (原点正規化済み)
const SONGSTERR_KNOWN_GLYPHS: Array<{ char: string; d: string; holes: number }> = [
  {
    char: '0',
    holes: 1,
    d: 'M 6.51 5.06 c 0 1.8 -0.2 5.17 -3.25 5.17 S 0 6.86 0 5.06 C 0.01 3.26 0.27 0 3.26 0 C 6.25 0 6.51 3.26 6.51 5.06 Z M 3.26 8.64 C 4.49 8.64 4.5 6.76 4.5 5.06 c 0 -1.5 0 -3.47 -1.24 -3.47 S 2.01 3.56 2.01 5.06 c 0 1.7 0.01 3.58 1.25 3.58 Z',
  },
  {
    char: '2',
    holes: 0,
    d: 'M 0.21 2.95 c 0.2 -2.28 1.77 -2.95 3.4 -2.95 c 2 0 3.13 1.2 3.12 2.95 C 6.71 5.42 3.48 7.05 2.92 8.27 h 3.8 v 1.78 h -6.72 C 0.21 6.83 4.48 5.18 4.78 3.14 c 0.1 -0.8 -0.29 -1.5 -1.16 -1.56 c -1.2 -0.08 -1.47 0.86 -1.5 1.57 l -1.92 -0.2 Z',
  },
  {
    char: '3',
    holes: 0,
    d: 'M 6.64 7.4 A 3.28 3.28 0 0 1 3.32 10.23 c -2.03 0 -3.2 -1.31 -3.32 -2.83 l 1.86 -0.22 c 0.04 0.62 0.48 1.5 1.48 1.46 c 0.76 -0.04 1.26 -0.65 1.33 -1.47 C 4.73 6.43 4.43 4.93 2.47 5.54 l 0.2 -1.57 C 3.57 4.03 4.15 3.59 4.26 2.91 c 0.1 -0.73 -0.27 -1.31 -1.08 -1.33 c -0.81 -0.02 -1.23 0.71 -1.27 1.34 l -1.77 -0.3 c 0.3 -1.75 1.3 -2.5 2.97 -2.62 c 1.57 -0.1 3.09 1 3.09 2.62 c 0 0.82 -0.54 1.58 -1.43 2.06 c 0.5 0.08 2.06 0.7 1.87 2.72 Z',
  },
];

const CANVAS_W = 24;
const CANVAS_H = 28;
const INNER_W = 18;
const INNER_H = 22;

interface GlyphTemplate {
  char: string;
  holes: number;
  aspect: number;
  bits: Uint8Array;
  dilated: Uint8Array;
  count: number;
  bonus: number;
}

let cachedCanvas: HTMLCanvasElement | null = null;
let cachedCtx: CanvasRenderingContext2D | null = null;
let templates: GlyphTemplate[] | null = null;

function getCtx(): CanvasRenderingContext2D | null {
  if (cachedCtx) return cachedCtx;
  cachedCanvas = document.createElement('canvas');
  cachedCanvas.width = CANVAS_W;
  cachedCanvas.height = CANVAS_H;
  cachedCtx = cachedCanvas.getContext('2d', { willReadFrequently: true });
  return cachedCtx;
}

function dilateBits(bits: Uint8Array): Uint8Array {
  const out = new Uint8Array(bits.length);
  for (let y = 0; y < CANVAS_H; y++) {
    for (let x = 0; x < CANVAS_W; x++) {
      if (!bits[y * CANVAS_W + x]) continue;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= CANVAS_H) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= CANVAS_W) continue;
          out[ny * CANVAS_W + nx] = 1;
        }
      }
    }
  }
  return out;
}

/**
 * 任意の (minX, minY, w, h) を持つ SVG パス文字列を 24x28 キャンバスに正規化ラスタライズし、
 * 二値ビット配列とタイトなピクセル比率を返す。
 */
function rasterizePathToBits(
  d: string,
  bbox: { minX: number; minY: number; w: number; h: number }
): { bits: Uint8Array; dilated: Uint8Array; count: number; aspect: number } | null {
  const ctx = getCtx();
  if (!ctx || bbox.w <= 0 || bbox.h <= 0) return null;

  // まず余裕を持って描画して実ピクセルのタイトな bbox を取得
  const tmpW = 48;
  const tmpH = 48;
  const tmpCanvas = document.createElement('canvas');
  tmpCanvas.width = tmpW;
  tmpCanvas.height = tmpH;
  const tctx = tmpCanvas.getContext('2d', { willReadFrequently: true });
  if (!tctx) return null;

  const preScale = Math.min(34 / Math.max(bbox.w, 1), 34 / Math.max(bbox.h, 1));
  tctx.clearRect(0, 0, tmpW, tmpH);
  tctx.save();
  tctx.translate(tmpW / 2 - (bbox.minX + bbox.w / 2) * preScale, tmpH / 2 - (bbox.minY + bbox.h / 2) * preScale);
  tctx.scale(preScale, preScale);
  tctx.fillStyle = '#000';
  try {
    tctx.fill(new Path2D(d), 'evenodd');
  } catch {
    return null;
  }
  tctx.restore();

  const img = tctx.getImageData(0, 0, tmpW, tmpH).data;
  let pxMinX = tmpW;
  let pxMaxX = -1;
  let pxMinY = tmpH;
  let pxMaxY = -1;
  for (let y = 0; y < tmpH; y++) {
    for (let x = 0; x < tmpW; x++) {
      if (img[(y * tmpW + x) * 4 + 3] >= 80) {
        if (x < pxMinX) pxMinX = x;
        if (x > pxMaxX) pxMaxX = x;
        if (y < pxMinY) pxMinY = y;
        if (y > pxMaxY) pxMaxY = y;
      }
    }
  }
  if (pxMaxX < pxMinX || pxMaxY < pxMinY) return null;

  const rw = pxMaxX - pxMinX + 1;
  const rh = pxMaxY - pxMinY + 1;
  const aspect = rw / rh;

  // 正規化キャンバス (24x28) の中央に縦横比を保って転写
  ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
  const scale = Math.min(INNER_W / rw, INNER_H / rh);
  const dw = rw * scale;
  const dh = rh * scale;
  const dx = (CANVAS_W - dw) / 2;
  const dy = (CANVAS_H - dh) / 2;
  ctx.drawImage(tmpCanvas, pxMinX, pxMinY, rw, rh, dx, dy, dw, dh);

  const norm = ctx.getImageData(0, 0, CANVAS_W, CANVAS_H).data;
  const bits = new Uint8Array(CANVAS_W * CANVAS_H);
  let count = 0;
  for (let i = 0; i < bits.length; i++) {
    if (norm[i * 4 + 3] >= 75) {
      bits[i] = 1;
      count++;
    }
  }
  if (count < 8) return null;

  return { bits, dilated: dilateBits(bits), count, aspect };
}

function rasterizeFontCharToBits(
  ch: string,
  font: string
): { bits: Uint8Array; dilated: Uint8Array; count: number; aspect: number } | null {
  const ctx = getCtx();
  if (!ctx) return null;

  const tmpW = 48;
  const tmpH = 48;
  const tmpCanvas = document.createElement('canvas');
  tmpCanvas.width = tmpW;
  tmpCanvas.height = tmpH;
  const tctx = tmpCanvas.getContext('2d', { willReadFrequently: true });
  if (!tctx) return null;

  tctx.clearRect(0, 0, tmpW, tmpH);
  tctx.fillStyle = '#000';
  tctx.font = font;
  tctx.textAlign = 'center';
  tctx.textBaseline = 'middle';
  tctx.fillText(ch, tmpW / 2, tmpH / 2);

  const img = tctx.getImageData(0, 0, tmpW, tmpH).data;
  let pxMinX = tmpW;
  let pxMaxX = -1;
  let pxMinY = tmpH;
  let pxMaxY = -1;
  for (let y = 0; y < tmpH; y++) {
    for (let x = 0; x < tmpW; x++) {
      if (img[(y * tmpW + x) * 4 + 3] >= 80) {
        if (x < pxMinX) pxMinX = x;
        if (x > pxMaxX) pxMaxX = x;
        if (y < pxMinY) pxMinY = y;
        if (y > pxMaxY) pxMaxY = y;
      }
    }
  }
  if (pxMaxX < pxMinX || pxMaxY < pxMinY) return null;

  const rw = pxMaxX - pxMinX + 1;
  const rh = pxMaxY - pxMinY + 1;
  const aspect = rw / rh;

  ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
  const scale = Math.min(INNER_W / rw, INNER_H / rh);
  const dw = rw * scale;
  const dh = rh * scale;
  const dx = (CANVAS_W - dw) / 2;
  const dy = (CANVAS_H - dh) / 2;
  ctx.drawImage(tmpCanvas, pxMinX, pxMinY, rw, rh, dx, dy, dw, dh);

  const norm = ctx.getImageData(0, 0, CANVAS_W, CANVAS_H).data;
  const bits = new Uint8Array(CANVAS_W * CANVAS_H);
  let count = 0;
  for (let i = 0; i < bits.length; i++) {
    if (norm[i * 4 + 3] >= 75) {
      bits[i] = 1;
      count++;
    }
  }
  if (count < 8) return null;

  return { bits, dilated: dilateBits(bits), count, aspect };
}

function getTemplates(): GlyphTemplate[] {
  if (templates) return templates;
  const out: GlyphTemplate[] = [];

  // 1. Songsterr 実測パス由来の高精度テンプレート
  for (const g of SONGSTERR_KNOWN_GLYPHS) {
    const subs = splitSubpaths(g.d);
    if (subs.length === 0) continue;
    const minX = Math.min(...subs.map((s) => s.minX));
    const minY = Math.min(...subs.map((s) => s.minY));
    const maxX = Math.max(...subs.map((s) => s.maxX));
    const maxY = Math.max(...subs.map((s) => s.maxY));
    const r = rasterizePathToBits(g.d, { minX, minY, w: maxX - minX, h: maxY - minY });
    if (r) {
      out.push({
        char: g.char,
        holes: g.holes,
        aspect: r.aspect,
        bits: r.bits,
        dilated: r.dilated,
        count: r.count,
        bonus: 0.04,
      });
    }
  }

  // 2. 標準ボールドサンセリフ体による全文字テンプレート (0..9, X)
  const expectedHoles: Record<string, number> = {
    '0': 1,
    '1': 0,
    '2': 0,
    '3': 0,
    '4': 1,
    '5': 0,
    '6': 1,
    '7': 0,
    '8': 2,
    '9': 1,
    X: 0,
  };
  const fonts = [
    '700 28px Arial, Helvetica, sans-serif',
    '700 28px "Segoe UI", -apple-system, BlinkMacSystemFont, sans-serif',
    '800 28px sans-serif',
  ];

  for (const ch of Object.keys(expectedHoles)) {
    for (const font of fonts) {
      const r = rasterizeFontCharToBits(ch, font);
      if (!r) continue;
      out.push({
        char: ch,
        holes: expectedHoles[ch],
        aspect: r.aspect,
        bits: r.bits,
        dilated: r.dilated,
        count: r.count,
        bonus: 0,
      });
    }
  }

  templates = out;
  return out;
}

/**
 * SVG path の `d` 属性を独立したサブパス (M ... Z) に分割し、ローカル bbox を計算する。
 */
export function splitSubpaths(d: string): SubpathInfo[] {
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+)(?:[eE][-+]?\d+)?/g);
  if (!tokens) return [];

  const results: SubpathInfo[] = [];
  let i = 0;
  let cmd = '';
  let cx = 0;
  let cy = 0;
  let startX = 0;
  let startY = 0;

  let curParts: string[] = [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const includePt = (x: number, y: number) => {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  };

  const flush = () => {
    if (curParts.length > 0 && Number.isFinite(minX)) {
      const w = maxX - minX;
      const h = maxY - minY;
      results.push({
        d: curParts.join(' '),
        minX,
        minY,
        maxX,
        maxY,
        w,
        h,
        cx: (minX + maxX) / 2,
        cy: (minY + maxY) / 2,
        area: w * h,
      });
    }
    curParts = [];
    minX = Infinity;
    minY = Infinity;
    maxX = -Infinity;
    maxY = -Infinity;
  };

  const num = () => {
    const v = parseFloat(tokens[i++]);
    return Number.isFinite(v) ? v : 0;
  };

  while (i < tokens.length) {
    if (/^[a-zA-Z]$/.test(tokens[i])) {
      cmd = tokens[i++];
    }

    switch (cmd) {
      case 'M': {
        flush();
        cx = num();
        cy = num();
        startX = cx;
        startY = cy;
        includePt(cx, cy);
        curParts.push(`M ${cx} ${cy}`);
        cmd = 'L';
        break;
      }
      case 'm': {
        flush();
        cx += num();
        cy += num();
        startX = cx;
        startY = cy;
        includePt(cx, cy);
        // 独立サブパスとして描画できるよう絶対座標 M に変換
        curParts.push(`M ${cx} ${cy}`);
        cmd = 'l';
        break;
      }
      case 'L': {
        cx = num();
        cy = num();
        includePt(cx, cy);
        curParts.push(`L ${cx} ${cy}`);
        break;
      }
      case 'l': {
        const dx = num();
        const dy = num();
        cx += dx;
        cy += dy;
        includePt(cx, cy);
        curParts.push(`l ${dx} ${dy}`);
        break;
      }
      case 'H': {
        cx = num();
        includePt(cx, cy);
        curParts.push(`H ${cx}`);
        break;
      }
      case 'h': {
        const dx = num();
        cx += dx;
        includePt(cx, cy);
        curParts.push(`h ${dx}`);
        break;
      }
      case 'V': {
        cy = num();
        includePt(cx, cy);
        curParts.push(`V ${cy}`);
        break;
      }
      case 'v': {
        const dy = num();
        cy += dy;
        includePt(cx, cy);
        curParts.push(`v ${dy}`);
        break;
      }
      case 'C': {
        const x1 = num();
        const y1 = num();
        const x2 = num();
        const y2 = num();
        cx = num();
        cy = num();
        includePt(x1, y1);
        includePt(x2, y2);
        includePt(cx, cy);
        curParts.push(`C ${x1} ${y1} ${x2} ${y2} ${cx} ${cy}`);
        break;
      }
      case 'c': {
        const dx1 = num();
        const dy1 = num();
        const dx2 = num();
        const dy2 = num();
        const dx = num();
        const dy = num();
        includePt(cx + dx1, cy + dy1);
        includePt(cx + dx2, cy + dy2);
        cx += dx;
        cy += dy;
        includePt(cx, cy);
        curParts.push(`c ${dx1} ${dy1} ${dx2} ${dy2} ${dx} ${dy}`);
        break;
      }
      case 'S': {
        const x2 = num();
        const y2 = num();
        cx = num();
        cy = num();
        includePt(x2, y2);
        includePt(cx, cy);
        curParts.push(`S ${x2} ${y2} ${cx} ${cy}`);
        break;
      }
      case 's': {
        const dx2 = num();
        const dy2 = num();
        const dx = num();
        const dy = num();
        includePt(cx + dx2, cy + dy2);
        cx += dx;
        cy += dy;
        includePt(cx, cy);
        curParts.push(`s ${dx2} ${dy2} ${dx} ${dy}`);
        break;
      }
      case 'Q': {
        const x1 = num();
        const y1 = num();
        cx = num();
        cy = num();
        includePt(x1, y1);
        includePt(cx, cy);
        curParts.push(`Q ${x1} ${y1} ${cx} ${cy}`);
        break;
      }
      case 'q': {
        const dx1 = num();
        const dy1 = num();
        const dx = num();
        const dy = num();
        includePt(cx + dx1, cy + dy1);
        cx += dx;
        cy += dy;
        includePt(cx, cy);
        curParts.push(`q ${dx1} ${dy1} ${dx} ${dy}`);
        break;
      }
      case 'T': {
        cx = num();
        cy = num();
        includePt(cx, cy);
        curParts.push(`T ${cx} ${cy}`);
        break;
      }
      case 't': {
        const dx = num();
        const dy = num();
        cx += dx;
        cy += dy;
        includePt(cx, cy);
        curParts.push(`t ${dx} ${dy}`);
        break;
      }
      case 'A': {
        const rx = num();
        const ry = num();
        const rot = num();
        const large = num();
        const sweep = num();
        const nx = num();
        const ny = num();
        // 円弧の膨らみ分も軽く含める
        includePt((cx + nx) / 2, (cy + ny) / 2);
        cx = nx;
        cy = ny;
        includePt(cx, cy);
        curParts.push(`A ${rx} ${ry} ${rot} ${large} ${sweep} ${nx} ${ny}`);
        break;
      }
      case 'a': {
        const rx = num();
        const ry = num();
        const rot = num();
        const large = num();
        const sweep = num();
        const dx = num();
        const dy = num();
        cx += dx;
        cy += dy;
        includePt(cx, cy);
        curParts.push(`a ${rx} ${ry} ${rot} ${large} ${sweep} ${dx} ${dy}`);
        break;
      }
      case 'Z':
      case 'z': {
        cx = startX;
        cy = startY;
        curParts.push('Z');
        flush();
        break;
      }
      default: {
        i++;
        break;
      }
    }
  }
  flush();
  return results;
}

/**
 * サブパス群から、外枠＋内側の穴を 1文字 (GlyphGroup) にまとめる。
 */
function groupGlyphSubpaths(subpaths: SubpathInfo[]): GlyphGroup[] {
  // フレット数字らしいサイズのサブパスだけを抽出 (極小のドットや長大な線を除外)
  const valid = subpaths.filter((s) => s.h >= 2.2 && s.h <= 24 && s.w >= 1.2 && s.w <= 18);
  // 大きい順 (外枠が先、内側の穴が後) に並べる
  valid.sort((a, b) => b.area - a.area);

  const groups: GlyphGroup[] = [];

  for (const sub of valid) {
    let parent: GlyphGroup | null = null;
    for (const g of groups) {
      const o = g.outer;
      // 中心が外枠の内側にあり、かつ外枠より明確に小さい場合は「内側の穴」とみなす
      if (
        sub.cx >= o.minX - 0.5 &&
        sub.cx <= o.maxX + 0.5 &&
        sub.cy >= o.minY - 0.5 &&
        sub.cy <= o.maxY + 0.5 &&
        sub.area < o.area * 0.72
      ) {
        parent = g;
        break;
      }
    }

    if (parent) {
      parent.holes.push(sub);
      parent.subpaths.push(sub);
      parent.combinedD += ' ' + sub.d;
    } else {
      // 単独の極小部品 (外枠には小さすぎる破片) はスキップ
      if (sub.h < 5.5) continue;
      groups.push({
        outer: sub,
        holes: [],
        subpaths: [sub],
        combinedD: sub.d,
      });
    }
  }

  return groups;
}

/**
 * 1文字の GlyphGroup を 0..9 または X に識別する。
 */
function classifyGlyph(group: GlyphGroup): { char: string; score: number } | null {
  const o = group.outer;
  const rast = rasterizePathToBits(group.combinedD, o);
  if (!rast) return null;

  const tpls = getTemplates();
  const holeCount = group.holes.length;
  const firstHole = group.holes[0];
  const holeRelY = firstHole ? (firstHole.cy - o.minY) / Math.max(1, o.h) : -1;
  const holeHeightRatio = firstHole ? firstHole.h / Math.max(1, o.h) : 0;

  let bestChar = '';
  let bestScore = -1;

  for (const tpl of tpls) {
    // ソフト一致率 (1px 誤差許容の双方向 Dice 係数)
    let hitA = 0;
    let hitB = 0;
    const len = rast.bits.length;
    for (let k = 0; k < len; k++) {
      if (rast.bits[k] && tpl.dilated[k]) hitA++;
      if (tpl.bits[k] && rast.dilated[k]) hitB++;
    }
    const softF1 = (hitA / rast.count + hitB / tpl.count) / 2;

    // 厳密 IoU も少し混ぜて細部の違いを識別 (3 vs 5 vs 2 など)
    let exactInter = 0;
    for (let k = 0; k < len; k++) {
      if (rast.bits[k] && tpl.bits[k]) exactInter++;
    }
    const exactIoU = exactInter / (rast.count + tpl.count - exactInter);

    let score = softF1 * 0.62 + exactIoU * 0.38 + tpl.bonus;

    // アスペクト比ペナルティ (細長い '1' と幅広の文字を明確に分離)
    const aspectDiff = Math.abs(rast.aspect - tpl.aspect);
    score -= aspectDiff * 0.35;

    // トポロジー (穴の数と位置) による決定的な加点/減点
    if (holeCount === tpl.holes) {
      score += 0.16;
    } else if (Math.abs(holeCount - tpl.holes) === 1) {
      score -= 0.14;
    } else {
      score -= 0.3;
    }

    if (holeCount >= 2 && tpl.char === '8') {
      score += 0.2;
    } else if (holeCount === 1) {
      if (tpl.char === '6' && holeRelY > 0.56) score += 0.18;
      if (tpl.char === '9' && holeRelY < 0.44) score += 0.18;
      if (tpl.char === '0' && holeRelY >= 0.42 && holeRelY <= 0.58 && holeHeightRatio >= 0.45) {
        score += 0.18;
      }
      if (tpl.char === '4' && holeRelY >= 0.34 && holeRelY <= 0.62 && holeHeightRatio < 0.48) {
        score += 0.08;
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestChar = tpl.char;
    }
  }

  // ゴミ図形 (カッコや装飾など) を弾くための最低スコア閾値
  if (bestScore < 0.52) return null;
  return { char: bestChar, score: bestScore };
}

const pathCache = new WeakMap<SVGPathElement, { d: string; glyphs: RecognizedPathGlyph[] }>();

/**
 * 1つの <path data-notes-measure="..."> 要素から全フレット文字を認識し (キャッシュ付き) 返す。
 */
export function recognizeFretGlyphsFromPath(pathEl: SVGPathElement): RecognizedPathGlyph[] {
  const d = pathEl.getAttribute('d') || '';
  if (!d) return [];

  const cached = pathCache.get(pathEl);
  if (cached && cached.d === d) return cached.glyphs;

  const subpaths = splitSubpaths(d);
  const groups = groupGlyphSubpaths(subpaths);
  const glyphs: RecognizedPathGlyph[] = [];

  for (const g of groups) {
    const cls = classifyGlyph(g);
    if (!cls) continue;
    glyphs.push({
      localX: g.outer.cx,
      localY: g.outer.cy,
      width: g.outer.w,
      height: g.outer.h,
      char: cls.char,
      score: cls.score,
    });
  }

  pathCache.set(pathEl, { d, glyphs });
  return glyphs;
}
