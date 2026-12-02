import {
  analyzeSimpleMuteGuide,
  fingerSimpleBeat,
  guessChordName,
  solveSimplePositions,
  type Fingering,
  type MuteGuideInfo,
  type SimpleBeat,
  type SimpleNote,
} from '../guide/core';
import { recognizeFretGlyphsFromPath } from './svgFretOcr';

export interface PositionedBeat {
  x: number;
  beat: SimpleBeat;
}

export interface ReaderDiagnostics {
  svgCount: number;
  canvasCount: number;
  cursorFound: boolean;
  cursorStrategy: string;
  cursorRect: { x: number; top: number; height: number; width: number } | null;
  rowCount: number;
  stringCount: number;
  beatCount: number;
  currentBeatIndex: number;
  matchedTabLabel: boolean;
  sampleSvgSummary: {
    tag: string;
    id: string;
    cls: string;
    rect: { w: number; h: number; top: number };
    counts: Record<string, number>;
    sampleTexts: string[];
  } | null;
  activeRowDebug: {
    stringYs: number[];
    stringGap: number;
    voicePathCount: number;
    firstBeats: string[];
    textCount: number;
    sampleRowTexts: Array<{ t: string; x: number; y: number; h: number }>;
    fretLikeTexts: Array<{ t: string; x: number; y: number; h: number }>;
    sampleUseHrefs: string[];
    parentChildTags: string[];
  } | null;
  cursorCandidates: Array<{
    tag: string;
    id: string;
    cls: string;
    w: number;
    h: number;
    x: number;
    top: number;
    color: string;
  }>;
}

export interface SongsterrReadSnapshot {
  status: 'tracking' | 'waiting-cursor' | 'waiting-tab';
  current: Fingering | null;
  next: Fingering | null;
  currentChord: string | null;
  nextChord: string | null;
  muteInfo: MuteGuideInfo;
  stringCount: number;
  diagnostics: ReaderDiagnostics;
}

interface CursorHit {
  element: Element;
  x: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
  strategy: string;
}

interface TabRow {
  svgs: SVGSVGElement[];
  stringYs: number[];
  stringGap: number;
  top: number;
  bottom: number;
  left: number;
  right: number;
  beats: PositionedBeat[];
}

function isElementVisible(el: Element): boolean {
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 0 || rect.height > 0;
}

/**
 * CSS color 文字列 (rgb / rgba) が鮮やかなアクセント色 (Songsterr の緑カーソル等) か判定する。
 */
function classifyAccentColor(color: string | null | undefined): 'green' | 'blue' | 'red' | null {
  if (!color || color === 'none' || color === 'transparent') return null;
  const m = color.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i);
  if (!m) return null;
  const r = Number(m[1]);
  const g = Number(m[2]);
  const b = Number(m[3]);
  const a = m[4] !== undefined ? Number(m[4]) : 1;
  if (a < 0.25) return null;

  if (g >= 110 && g > r + 35 && g > b + 20) return 'green';
  if (r >= 170 && r > g + 55 && r > b + 55) return 'red';
  if (b >= 150 && b > r + 45 && b > g + 15) return 'blue';
  return null;
}

function getElementAccentColor(el: Element): { kind: 'green' | 'blue' | 'red'; raw: string } | null {
  const style = window.getComputedStyle(el);
  const candidates = [
    el.getAttribute('stroke'),
    style.stroke,
    style.borderColor,
    style.borderLeftColor,
    style.outlineColor,
    el.getAttribute('fill'),
    style.fill,
    style.backgroundColor,
  ];
  for (const c of candidates) {
    const kind = classifyAccentColor(c);
    if (kind && c) return { kind, raw: c };
  }
  return null;
}

function classNameOf(el: Element): string {
  const c = (el as HTMLElement).className;
  if (typeof c === 'string') return c;
  if (c && typeof (c as unknown as SVGAnimatedString).baseVal === 'string') {
    return (c as unknown as SVGAnimatedString).baseVal;
  }
  return '';
}

/**
 * 画面上の Songsterr（または互換 SVG タブ譜）のアクティブな再生カーソルを探す。
 * セレクタ探索 + 視覚特徴 (緑/赤/青の縦長カーソル枠・縦線) のハイブリッド方式。
 */
function findActiveCursor(
  rows: TabRow[]
): { hit: CursorHit | null; candidates: ReaderDiagnostics['cursorCandidates'] } {
  const vh = window.innerHeight;
  const candidates: ReaderDiagnostics['cursorCandidates'] = [];
  let best: (CursorHit & { score: number }) | null = null;

  const consider = (el: Element, strategy: string, baseScore: number, colorLabel = '') => {
    if (el.closest('#sfg-overlay-host')) return;
    if (!isElementVisible(el)) return;

    const rect = el.getBoundingClientRect();
    if (rect.height < 26 || rect.height > 320) return;
    if (rect.width < 1 || rect.width > 64) return;
    // 極端に正方形・横長のアイコン/ボタンを除外
    if (rect.height < rect.width * 1.4 && rect.width > 16) return;

    const inView = rect.bottom >= 0 && rect.top <= vh;
    const centerY = (rect.top + rect.bottom) / 2;

    // 検出済みの TAB 行に重なっていれば特大ボーナス
    let overlapsTabRow = false;
    for (const r of rows) {
      if (rect.bottom >= r.top - 30 && rect.top <= r.bottom + 30 && rect.left >= r.left - 30 && rect.right <= r.right + 30) {
        overlapsTabRow = true;
        break;
      }
    }

    const score =
      baseScore +
      (inView ? 180 : 0) +
      (overlapsTabRow ? 260 : 0) +
      (rect.width <= 26 ? 40 : 0) -
      Math.abs(centerY - vh * 0.42) * 0.04;

    if (candidates.length < 8) {
      candidates.push({
        tag: el.tagName.toLowerCase(),
        id: el.id || '',
        cls: classNameOf(el).slice(0, 40),
        w: Math.round(rect.width),
        h: Math.round(rect.height),
        x: Math.round(rect.left + rect.width / 2),
        top: Math.round(rect.top),
        color: colorLabel || strategy,
      });
    }

    if (!best || score > best.score) {
      best = {
        element: el,
        x: rect.left + rect.width / 2,
        top: rect.top,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
        strategy,
        score,
      };
    }
  };

  // 戦略 1: 明示セレクタ (Songsterr 既知・alphaTab・汎用 cursor)
  const selectorStrategies: Array<{ name: string; selector: string; base: number }> = [
    {
      name: 'songsterr-use-playhead',
      selector: 'use[href*="cursor-playhead"], use[xlink\\:href*="cursor-playhead"]',
      base: 900,
    },
    {
      name: 'songsterr-playhead-attr',
      selector: '[id*="cursor" i], [data-testid*="cursor" i], [data-testid*="playhead" i]',
      base: 760,
    },
    {
      name: 'generic-cursor-class',
      selector: '.at-cursor-beat, [class*="cursor" i], [class*="playhead" i]',
      base: 640,
    },
  ];

  for (const st of selectorStrategies) {
    let nodes: NodeListOf<Element>;
    try {
      nodes = document.querySelectorAll(st.selector);
    } catch {
      continue;
    }
    for (const el of Array.from(nodes)) {
      consider(el, st.name, st.base);
    }
    if (best && st.base >= 900) {
      return { hit: best, candidates };
    }
  }

  // 戦略 2: 視覚特徴検出 (Songsterr の緑枠縦長カーソルなど、クラス名が難読化されていても検出)
  const searchRoots: Element[] = [];
  if (rows.length > 0) {
    const parents = new Set<Element>();
    for (const r of rows) {
      for (const svg of r.svgs) {
        searchRoots.push(svg);
        if (svg.parentElement) parents.add(svg.parentElement);
        if (svg.parentElement?.parentElement) parents.add(svg.parentElement.parentElement);
      }
    }
    for (const p of parents) searchRoots.push(p);
  } else {
    searchRoots.push(document.body);
  }

  const visited = new Set<Element>();
  for (const root of searchRoots) {
    const els = root.querySelectorAll('path, rect, use, line, div');
    for (const el of Array.from(els)) {
      if (visited.has(el) || el.closest('#sfg-overlay-host')) continue;
      visited.add(el);

      const rect = el.getBoundingClientRect();
      if (rect.height < 42 || rect.height > 240) continue;
      if (rect.width < 1.5 || rect.width > 36) continue;
      if (rect.bottom < -40 || rect.top > vh + 40) continue;

      const accent = getElementAccentColor(el);
      if (!accent) continue;

      // Songsterr の緑カーソルを最優先
      const bonus = accent.kind === 'green' ? 840 : accent.kind === 'red' ? 780 : 620;
      consider(el, `visual-${accent.kind}-cursor`, bonus, `${accent.kind}:${accent.raw}`);
    }
  }

  return { hit: best, candidates };
}

/**
 * SVG の <path d="..."> から水平セグメントのローカル (x1, x2, y) を抽出する。
 */
function extractHorizontalSegmentsFromPathD(d: string): Array<{ x1: number; x2: number; y: number }> {
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+)(?:[eE][-+]?\d+)?/g);
  if (!tokens) return [];

  const segments: Array<{ x1: number; x2: number; y: number }> = [];
  let cmd = '';
  let i = 0;
  let cx = 0;
  let cy = 0;

  const nextNum = () => {
    const v = parseFloat(tokens[i++]);
    return Number.isFinite(v) ? v : 0;
  };

  while (i < tokens.length) {
    if (/^[a-zA-Z]$/.test(tokens[i])) {
      cmd = tokens[i++];
      if (cmd === 'Z' || cmd === 'z') continue;
    }

    switch (cmd) {
      case 'M':
        cx = nextNum();
        cy = nextNum();
        cmd = 'L';
        break;
      case 'm':
        cx += nextNum();
        cy += nextNum();
        cmd = 'l';
        break;
      case 'H': {
        const nx = nextNum();
        if (Math.abs(nx - cx) >= 24) {
          segments.push({ x1: Math.min(cx, nx), x2: Math.max(cx, nx), y: cy });
        }
        cx = nx;
        break;
      }
      case 'h': {
        const dx = nextNum();
        const nx = cx + dx;
        if (Math.abs(dx) >= 24) {
          segments.push({ x1: Math.min(cx, nx), x2: Math.max(cx, nx), y: cy });
        }
        cx = nx;
        break;
      }
      case 'V':
        cy = nextNum();
        break;
      case 'v':
        cy += nextNum();
        break;
      case 'L': {
        const nx = nextNum();
        const ny = nextNum();
        if (Math.abs(ny - cy) <= 1.2 && Math.abs(nx - cx) >= 24) {
          segments.push({ x1: Math.min(cx, nx), x2: Math.max(cx, nx), y: (cy + ny) / 2 });
        }
        cx = nx;
        cy = ny;
        break;
      }
      case 'l': {
        const dx = nextNum();
        const dy = nextNum();
        const nx = cx + dx;
        const ny = cy + dy;
        if (Math.abs(dy) <= 1.2 && Math.abs(dx) >= 24) {
          segments.push({ x1: Math.min(cx, nx), x2: Math.max(cx, nx), y: (cy + ny) / 2 });
        }
        cx = nx;
        cy = ny;
        break;
      }
      case 'C':
        i += 4;
        cx = nextNum();
        cy = nextNum();
        break;
      case 'c':
        i += 4;
        cx += nextNum();
        cy += nextNum();
        break;
      case 'S':
      case 'Q':
        i += 2;
        cx = nextNum();
        cy = nextNum();
        break;
      case 's':
      case 'q':
        i += 2;
        cx += nextNum();
        cy += nextNum();
        break;
      case 'T':
        cx = nextNum();
        cy = nextNum();
        break;
      case 't':
        cx += nextNum();
        cy += nextNum();
        break;
      case 'A':
        i += 5;
        cx = nextNum();
        cy = nextNum();
        break;
      case 'a':
        i += 5;
        cx += nextNum();
        cy += nextNum();
        break;
      default:
        i++;
        break;
    }
  }
  return segments;
}

/**
 * 複数の <svg> から水平線のクライアント Y 座標を収集する。
 */
function collectHorizontalLineYs(svgs: SVGSVGElement[]): number[] {
  const ys: number[] = [];

  for (const svg of svgs) {
    // 1. <line>
    for (const line of Array.from(svg.querySelectorAll('line'))) {
      const rect = line.getBoundingClientRect();
      if (rect.width >= 30 && rect.height <= 3) {
        ys.push(rect.top + rect.height / 2);
      }
    }

    // 2. 細い水平 <rect> / <use>
    for (const r of Array.from(svg.querySelectorAll('rect, use'))) {
      const rect = r.getBoundingClientRect();
      if (rect.width >= 30 && rect.height > 0 && rect.height <= 3) {
        ys.push(rect.top + rect.height / 2);
      }
    }

    // 3. <path> (単線および複数水平線まとめ path)
    for (const p of Array.from(svg.querySelectorAll('path'))) {
      const rect = p.getBoundingClientRect();
      if (rect.width < 30) continue;
      if (rect.height <= 3) {
        ys.push(rect.top + rect.height / 2);
        continue;
      }
      const d = p.getAttribute('d');
      if (!d || d.length > 12000) continue;
      const segs = extractHorizontalSegmentsFromPathD(d);
      if (segs.length === 0) continue;

      const ctm = p.getScreenCTM();
      if (ctm) {
        for (const seg of segs) {
          const sx1 = ctm.a * seg.x1 + ctm.c * seg.y + ctm.e;
          const sx2 = ctm.a * seg.x2 + ctm.c * seg.y + ctm.e;
          const sy = ctm.b * seg.x1 + ctm.d * seg.y + ctm.f;
          if (Math.abs(sx2 - sx1) >= 30) {
            ys.push(sy);
          }
        }
      }
    }
  }

  return ys;
}

/**
 * 水平線の Y 座標集合から、等間隔に並ぶ 4〜8本の弦ライングループをすべて抽出する。
 */
function findEquallySpacedStaffGroups(rawYs: number[]): number[][] {
  if (rawYs.length < 4) return [];
  const sorted = [...rawYs].sort((a, b) => a - b);

  const clustered: Array<{ y: number; count: number }> = [];
  for (const y of sorted) {
    const last = clustered[clustered.length - 1];
    if (last && Math.abs(y - last.y) <= 2.2) {
      last.y = (last.y * last.count + y) / (last.count + 1);
      last.count++;
    } else {
      clustered.push({ y, count: 1 });
    }
  }

  const ys = clustered.map((c) => c.y);
  const groups: number[][] = [];
  let i = 0;

  while (i < ys.length - 3) {
    const gap = ys[i + 1] - ys[i];
    if (gap < 5 || gap > 32) {
      i++;
      continue;
    }

    const group = [ys[i], ys[i + 1]];
    let j = i + 2;
    while (j < ys.length && group.length < 8) {
      const nextGap = ys[j] - group[group.length - 1];
      if (Math.abs(nextGap - gap) <= Math.max(2.2, gap * 0.24)) {
        group.push(ys[j]);
        j++;
      } else {
        break;
      }
    }

    if (group.length >= 4 && group.length <= 8) {
      groups.push(group);
      i = j;
    } else {
      i++;
    }
  }

  return groups;
}

function parseFretText(raw: string): { fret: number; isDead: boolean; isGhost: boolean } | null {
  // 不可視空白や装飾記号を軽く正規化
  const s = raw.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  if (!s) return null;

  const isGhost = s.startsWith('(') && s.endsWith(')');
  const inner = isGhost ? s.slice(1, -1).trim() : s;

  if (/^[xX✕×]$/.test(inner)) {
    return { fret: 0, isDead: true, isGhost };
  }
  if (/^\d{1,2}$/.test(inner)) {
    const n = parseInt(inner, 10);
    if (n >= 0 && n <= 24) {
      return { fret: n, isDead: false, isGhost };
    }
  }
  return null;
}

/**
 * SVG 群 (および必要に応じて親コンテナ内の HTML テキスト) からテキスト要素を収集する。
 */
function collectTextEntries(svgs: SVGSVGElement[]): Array<{ text: string; cx: number; cy: number; rect: DOMRect }> {
  const entries: Array<{ text: string; cx: number; cy: number; rect: DOMRect }> = [];

  for (const svg of svgs) {
    for (const el of Array.from(svg.querySelectorAll('text'))) {
      const tspans = Array.from(el.querySelectorAll('tspan'));
      const fullRect = el.getBoundingClientRect();

      if (tspans.length >= 2 && fullRect.width > 36) {
        for (const ts of tspans) {
          const text = (ts.textContent || '').trim();
          if (!text || text.length > 10) continue;
          const rect = ts.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) continue;
          entries.push({
            text,
            cx: rect.left + rect.width / 2,
            cy: rect.top + rect.height / 2,
            rect,
          });
        }
        continue;
      }

      const text = (el.textContent || '').trim();
      if (!text || text.length > 10) continue;
      if (fullRect.width <= 0 || fullRect.height <= 0) continue;
      entries.push({
        text,
        cx: fullRect.left + fullRect.width / 2,
        cy: fullRect.top + fullRect.height / 2,
        rect: fullRect,
      });
    }
  }

  return entries;
}

/**
 * 1つのタブ段(同じ Y 帯に並ぶ SVG 群)から、弦 Y 座標と領域だけを高速抽出する。
 * 拍(ノート)の解析はアクティブ行と次行のみ遅延実行して iPad でも軽快に保つ。
 */
function parseTabRow(svgs: SVGSVGElement[]): TabRow | null {
  const rawYs = collectHorizontalLineYs(svgs);
  const groups = findEquallySpacedStaffGroups(rawYs);
  if (groups.length === 0) return null;

  const textEntries = collectTextEntries(svgs);

  let bestGroup = groups[0];
  let bestScore = -1;

  for (const g of groups) {
    const gap = (g[g.length - 1] - g[0]) / Math.max(1, g.length - 1);
    const tol = Math.max(gap * 0.6, 5);
    let fretHits = 0;
    for (const t of textEntries) {
      if (!parseFretText(t.text)) continue;
      if (t.rect.height > gap * 4.2) continue;
      if (g.some((sy) => Math.abs(t.cy - sy) <= tol || (t.rect.top <= sy && t.rect.bottom >= sy))) {
        fretHits++;
      }
    }
    const score = fretHits * 10 + (g.length === 6 ? 3 : g.length === 4 ? 1 : 0);
    if (score > bestScore) {
      bestScore = score;
      bestGroup = g;
    }
  }

  const stringYs = bestGroup;
  const stringGap = (stringYs[stringYs.length - 1] - stringYs[0]) / Math.max(1, stringYs.length - 1);
  const topY = stringYs[0];
  const bottomY = stringYs[stringYs.length - 1];

  const rects = svgs.map((s) => s.getBoundingClientRect());
  return {
    svgs,
    stringYs,
    stringGap,
    top: topY,
    bottom: bottomY,
    left: Math.min(...rects.map((r) => r.left)),
    right: Math.max(...rects.map((r) => r.right)),
    beats: [],
  };
}

/**
 * Songsterr の <path data-notes-measure="..."> からベクターグリフ OCR でノートを抽出する。
 */
function extractVoicePathNotes(
  svgs: SVGSVGElement[],
  stringYs: number[],
  stringGap: number,
  pmRanges: Array<{ startX: number; endX: number }>
): Array<{ x: number; note: SimpleNote }> {
  const voicePaths: SVGPathElement[] = [];
  for (const svg of svgs) {
    const direct = Array.from(svg.querySelectorAll<SVGPathElement>('path[data-notes-measure]'));
    if (direct.length > 0) {
      voicePaths.push(...direct);
    } else {
      // 属性名が変わった場合のフォールバック: class に voice を含む path
      const byClass = Array.from(svg.querySelectorAll<SVGPathElement>('path[class*="voice" i]'));
      voicePaths.push(...byClass);
    }
  }

  if (voicePaths.length === 0) return [];

  interface MappedChar {
    stringIndex: number;
    cx: number;
    w: number;
    h: number;
    char: string;
  }

  const perString: MappedChar[][] = Array.from({ length: stringYs.length }, () => []);
  const yTol = Math.max(stringGap * 0.48, 4.5);

  for (const pathEl of voicePaths) {
    const ctm = pathEl.getScreenCTM();
    if (!ctm) continue;
    const scaleX = Math.hypot(ctm.a, ctm.b) || 1;
    const scaleY = Math.hypot(ctm.c, ctm.d) || 1;
    const glyphs = recognizeFretGlyphsFromPath(pathEl);

    for (const g of glyphs) {
      const cx = ctm.a * g.localX + ctm.c * g.localY + ctm.e;
      const cy = ctm.b * g.localX + ctm.d * g.localY + ctm.f;
      const screenW = g.width * scaleX;
      const screenH = g.height * scaleY;

      // 極端に大きすぎる/小さすぎる図形を除外
      if (screenH < stringGap * 0.42 || screenH > stringGap * 1.45) continue;

      let bestS = -1;
      let bestDist = Infinity;
      for (let s = 0; s < stringYs.length; s++) {
        const d = Math.abs(cy - stringYs[s]);
        if (d < bestDist) {
          bestDist = d;
          bestS = s;
        }
      }
      if (bestS === -1 || bestDist > yTol) continue;

      perString[bestS].push({
        stringIndex: bestS,
        cx,
        w: screenW,
        h: screenH,
        char: g.char,
      });
    }
  }

  // 同じ弦上で隣り合う 2文字を 2桁フレット (10〜24) に結合
  const rawNotes: Array<{ x: number; note: SimpleNote }> = [];
  for (let s = 0; s < perString.length; s++) {
    const list = perString[s].sort((a, b) => a.cx - b.cx);
    let i = 0;
    while (i < list.length) {
      const cur = list[i];
      const nxt = list[i + 1];

      if (
        nxt &&
        (cur.char === '1' || cur.char === '2') &&
        /^\d$/.test(nxt.char)
      ) {
        const curRight = cur.cx + cur.w / 2;
        const nxtLeft = nxt.cx - nxt.w / 2;
        const gap = nxtLeft - curRight;
        const centerDist = nxt.cx - cur.cx;
        const combinedVal = parseInt(cur.char + nxt.char, 10);

        if (
          combinedVal >= 10 &&
          combinedVal <= 24 &&
          gap <= Math.max(4.5, cur.h * 0.45) &&
          centerDist <= Math.max(cur.w, nxt.w) * 1.85
        ) {
          const midX = (cur.cx + nxt.cx) / 2;
          const isPalmMute = pmRanges.some((r) => midX >= r.startX && midX <= r.endX);
          rawNotes.push({
            x: midX,
            note: {
              stringIndex: s,
              fret: combinedVal,
              isDead: false,
              isPalmMute,
            },
          });
          i += 2;
          continue;
        }
      }

      const isDead = cur.char === 'X';
      const fret = isDead ? 0 : parseInt(cur.char, 10);
      const isPalmMute = pmRanges.some((r) => cur.cx >= r.startX && cur.cx <= r.endX);
      rawNotes.push({
        x: cur.cx,
        note: {
          stringIndex: s,
          fret: Number.isFinite(fret) ? fret : 0,
          isDead,
          isPalmMute,
        },
      });
      i += 1;
    }
  }

  return rawNotes;
}

/**
 * 指定された TabRow の拍リスト (beats) を抽出して埋める。
 * 1) Songsterr 本番の <path data-notes-measure> ベクター OCR を優先
 * 2) 該当パスが無ければ <text> ベース (デモ・互換 SVG) にフォールバック
 */
function populateRowBeats(row: TabRow): void {
  const { svgs, stringYs, stringGap } = row;
  const topY = stringYs[0];
  const textEntries = collectTextEntries(svgs);

  // パームミュート (P.M.) の X 範囲を検出
  const pmRanges: Array<{ startX: number; endX: number }> = [];
  for (const t of textEntries) {
    if (/^p\.?\s*m\.?$/i.test(t.text) && t.cy < topY - 1 && t.cy > topY - stringGap * 5.5) {
      pmRanges.push({ startX: t.rect.left - 8, endX: t.rect.right + 120 });
    }
  }

  if (pmRanges.length > 0) {
    for (const svg of svgs) {
      for (const el of Array.from(svg.querySelectorAll('line, path'))) {
        const dash = el.getAttribute('stroke-dasharray') || window.getComputedStyle(el).strokeDasharray;
        if (!dash || dash === 'none') continue;
        const rect = el.getBoundingClientRect();
        if (rect.height <= 6 && rect.top < topY && rect.top > topY - stringGap * 5.5) {
          for (const range of pmRanges) {
            if (rect.left <= range.endX && rect.right >= range.startX) {
              range.endX = Math.max(range.endX, rect.right + 8);
            }
          }
        }
      }
    }
  }

  // 1. Songsterr ベクターパス OCR
  let rawNotes = extractVoicePathNotes(svgs, stringYs, stringGap, pmRanges);

  // 2. <text> ベースへのフォールバック (互換 SVG / デモページ用)
  if (rawNotes.length === 0) {
    const yTolerance = Math.max(stringGap * 0.52, 4.5);
    for (const t of textEntries) {
      const parsed = parseFretText(t.text);
      if (!parsed) continue;
      if (t.rect.height > stringGap * 4.2) continue;

      let bestS = -1;
      let bestDist = Infinity;
      for (let s = 0; s < stringYs.length; s++) {
        const d = Math.abs(t.cy - stringYs[s]);
        if (d < bestDist) {
          bestDist = d;
          bestS = s;
        }
      }
      if (bestS === -1) continue;
      const strY = stringYs[bestS];
      const spansString = t.rect.top <= strY + 2 && t.rect.bottom >= strY - 2;
      if (bestDist > yTolerance && !spansString) continue;
      if (bestS === 0 && t.cy < topY - stringGap * 0.5) continue;

      const isPalmMute = pmRanges.some((r) => t.cx >= r.startX && t.cx <= r.endX);
      rawNotes.push({
        x: t.cx,
        note: {
          stringIndex: bestS,
          fret: parsed.fret,
          isDead: parsed.isDead,
          isTieDestination: parsed.isGhost,
          isPalmMute,
        },
      });
    }
  }

  rawNotes.sort((a, b) => a.x - b.x);
  const xThreshold = Math.max(9, stringGap * 0.72);
  const beats: PositionedBeat[] = [];

  for (const item of rawNotes) {
    const last = beats[beats.length - 1];
    if (last && Math.abs(item.x - last.x) <= xThreshold) {
      const existsSameString = last.beat.notes.some((n) => n.stringIndex === item.note.stringIndex);
      if (!existsSameString) {
        last.beat.notes.push(item.note);
        last.x = (last.x * (last.beat.notes.length - 1) + item.x) / last.beat.notes.length;
      }
    } else {
      beats.push({
        x: item.x,
        beat: { notes: [item.note] },
      });
    }
  }

  row.beats = beats;
}

/**
 * ページ上のタブ譜 SVG を「行 (同じ縦位置のグループ)」にまとめ、各行をパースする。
 */
function collectTabRows(): {
  rows: TabRow[];
  svgCount: number;
  canvasCount: number;
  sampleSvgSummary: ReaderDiagnostics['sampleSvgSummary'];
} {
  const canvasCount = document.querySelectorAll('canvas').length;
  const allSvgs = Array.from(document.querySelectorAll('svg')).filter((svg) => {
    if (svg.closest('#sfg-overlay-host')) return false;
    const rect = svg.getBoundingClientRect();
    return rect.width >= 60 && rect.height >= 40;
  });

  if (allSvgs.length === 0) {
    return { rows: [], svgCount: 0, canvasCount, sampleSvgSummary: null };
  }

  const vh = window.innerHeight;
  const entries = allSvgs
    .map((svg) => ({ svg, rect: svg.getBoundingClientRect() }))
    .sort((a, b) => a.rect.top - b.rect.top || a.rect.left - b.rect.left);

  // 診断用: 画面中央に最も近い大きめ SVG のタグ構造サマリを 1 件だけ採取
  const midEntry =
    entries
      .filter((e) => e.rect.bottom >= 0 && e.rect.top <= vh)
      .sort((a, b) => Math.abs(a.rect.top - vh * 0.35) - Math.abs(b.rect.top - vh * 0.35))[0] ?? entries[0];
  const sampleSvg = midEntry.svg;
  const sampleTexts = Array.from(sampleSvg.querySelectorAll('text, tspan'))
    .map((el) => (el.textContent || '').trim())
    .filter(Boolean)
    .slice(0, 8);
  const sampleSvgSummary: ReaderDiagnostics['sampleSvgSummary'] = {
    tag: 'svg',
    id: sampleSvg.id || '',
    cls: classNameOf(sampleSvg).slice(0, 40),
    rect: {
      w: Math.round(midEntry.rect.width),
      h: Math.round(midEntry.rect.height),
      top: Math.round(midEntry.rect.top),
    },
    counts: {
      line: sampleSvg.querySelectorAll('line').length,
      path: sampleSvg.querySelectorAll('path').length,
      rect: sampleSvg.querySelectorAll('rect').length,
      text: sampleSvg.querySelectorAll('text').length,
      tspan: sampleSvg.querySelectorAll('tspan').length,
      use: sampleSvg.querySelectorAll('use').length,
      g: sampleSvg.querySelectorAll('g').length,
    },
    sampleTexts,
  };

  // 縦方向の位置が近い SVG 同士を同じ「段 (Row)」としてグループ化
  const svgGroups: SVGSVGElement[][] = [];
  for (const e of entries) {
    const lastGroup = svgGroups[svgGroups.length - 1];
    if (lastGroup) {
      const refRect = lastGroup[0].getBoundingClientRect();
      const overlapTop = Math.max(refRect.top, e.rect.top);
      const overlapBottom = Math.min(refRect.bottom, e.rect.bottom);
      const minH = Math.min(refRect.height, e.rect.height);
      if (overlapBottom - overlapTop > minH * 0.45) {
        lastGroup.push(e.svg);
        continue;
      }
    }
    svgGroups.push([e.svg]);
  }

  const rows: TabRow[] = [];
  for (const grp of svgGroups) {
    const parsed = parseTabRow(grp);
    if (parsed && parsed.stringYs.length >= 4) {
      rows.push(parsed);
    }
  }

  return { rows, svgCount: allSvgs.length, canvasCount, sampleSvgSummary };
}

function adjustTuningForStringCount(baseTuning: number[], stringCount: number): number[] {
  if (baseTuning.length === stringCount) return baseTuning;
  if (stringCount === 4) return [43, 38, 33, 28];
  if (stringCount === 5) return [43, 38, 33, 28, 23];
  if (stringCount === 7) return [64, 59, 55, 50, 45, 40, 35];
  if (stringCount === 8) return [64, 59, 55, 50, 45, 40, 35, 30];
  return baseTuning.slice(0, stringCount);
}

function buildActiveRowDebug(row: TabRow): ReaderDiagnostics['activeRowDebug'] {
  const texts = collectTextEntries(row.svgs);
  const useHrefs: string[] = [];
  for (const svg of row.svgs) {
    for (const u of Array.from(svg.querySelectorAll('use'))) {
      const h = u.getAttribute('href') || u.getAttribute('xlink:href') || '';
      if (h && useHrefs.length < 15) useHrefs.push(h);
    }
  }
  const fretLikeTexts = texts
    .filter((t) => parseFretText(t.text) !== null)
    .slice(0, 20)
    .map((t) => ({
      t: t.text,
      x: Math.round(t.cx),
      y: Math.round(t.cy),
      h: Math.round(t.rect.height),
    }));
  const parent = row.svgs[0]?.parentElement;
  const parentChildTags = parent
    ? Array.from(parent.children)
        .slice(0, 12)
        .map((c) => `${c.tagName.toLowerCase()}.${classNameOf(c).slice(0, 24)}`)
    : [];
  let voicePathCount = 0;
  for (const svg of row.svgs) {
    voicePathCount += svg.querySelectorAll('path[data-notes-measure], path[class*="voice" i]').length;
  }
  const firstBeats = row.beats.slice(0, 6).map((b) =>
    `@x${Math.round(b.x)}:` +
    b.beat.notes.map((n) => `s${n.stringIndex + 1}=${n.isDead ? 'X' : n.fret}`).join(',')
  );
  return {
    stringYs: row.stringYs.map((y) => Math.round(y)),
    stringGap: Math.round(row.stringGap * 10) / 10,
    voicePathCount,
    firstBeats,
    textCount: texts.length,
    sampleRowTexts: texts.slice(0, 16).map((t) => ({
      t: t.text,
      x: Math.round(t.cx),
      y: Math.round(t.cy),
      h: Math.round(t.rect.height),
    })),
    fretLikeTexts,
    sampleUseHrefs: useHrefs,
    parentChildTags,
  };
}

/**
 * 現在の Songsterr DOM スナップショットを読み取り、今と次の運指・ミュートガイドを返す。
 */
export function readSongsterrState(preferredTuning: number[]): SongsterrReadSnapshot {
  const { rows, svgCount, canvasCount, sampleSvgSummary } = collectTabRows();
  const { hit: cursor, candidates: cursorCandidates } = findActiveCursor(rows);

  const emptyMute = analyzeSimpleMuteGuide(null, null, preferredTuning);

  if (rows.length === 0) {
    return {
      status: 'waiting-tab',
      current: null,
      next: null,
      currentChord: null,
      nextChord: null,
      muteInfo: emptyMute,
      stringCount: preferredTuning.length,
      diagnostics: {
        svgCount,
        canvasCount,
        cursorFound: !!cursor,
        cursorStrategy: cursor?.strategy ?? 'none',
        cursorRect: cursor
          ? {
              x: Math.round(cursor.x),
              top: Math.round(cursor.top),
              height: Math.round(cursor.height),
              width: Math.round(cursor.width),
            }
          : null,
        rowCount: 0,
        stringCount: preferredTuning.length,
        beatCount: 0,
        currentBeatIndex: -1,
        matchedTabLabel: false,
        sampleSvgSummary,
        activeRowDebug: null,
        cursorCandidates,
      },
    };
  }

  // カーソルが乗っている行を特定
  let activeRowIdx = -1;
  if (cursor) {
    const cursorMidY = (cursor.top + cursor.bottom) / 2;
    let bestRowDist = Infinity;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const pad = r.stringGap * 3.5;
      const inVert = cursor.bottom >= r.top - pad && cursor.top <= r.bottom + pad;
      const midDist = Math.abs(cursorMidY - (r.top + r.bottom) / 2);
      if (inVert && midDist < bestRowDist) {
        bestRowDist = midDist;
        activeRowIdx = i;
      }
    }
    if (activeRowIdx === -1) {
      let minDist = Infinity;
      for (let i = 0; i < rows.length; i++) {
        const d = Math.abs(cursorMidY - (rows[i].top + rows[i].bottom) / 2);
        if (d < minDist) {
          minDist = d;
          activeRowIdx = i;
        }
      }
    }
  } else {
    activeRowIdx = 0;
  }

  const activeRow = rows[activeRowIdx];
  const nextRow = rows[activeRowIdx + 1] ?? null;

  // アクティブ行と次行のみ遅延 OCR 解析 (キャッシュにより2フレーム目以降は高速)
  populateRowBeats(activeRow);
  if (nextRow) populateRowBeats(nextRow);

  const activeRowDebug = buildActiveRowDebug(activeRow);
  const stringCount = activeRow.stringYs.length;
  const effectiveTuning = adjustTuningForStringCount(preferredTuning, stringCount);

  const combinedBeats: PositionedBeat[] = [...activeRow.beats];
  const activeRowBeatCount = activeRow.beats.length;
  if (nextRow && nextRow.beats.length > 0) {
    combinedBeats.push(...nextRow.beats.slice(0, 4));
  }

  if (combinedBeats.length === 0) {
    return {
      status: cursor ? 'tracking' : 'waiting-cursor',
      current: null,
      next: null,
      currentChord: null,
      nextChord: null,
      muteInfo: emptyMute,
      stringCount,
      diagnostics: {
        svgCount,
        canvasCount,
        cursorFound: !!cursor,
        cursorStrategy: cursor?.strategy ?? 'none',
        cursorRect: cursor
          ? {
              x: Math.round(cursor.x),
              top: Math.round(cursor.top),
              height: Math.round(cursor.height),
              width: Math.round(cursor.width),
            }
          : null,
        rowCount: rows.length,
        stringCount,
        beatCount: 0,
        currentBeatIndex: -1,
        matchedTabLabel: true,
        sampleSvgSummary,
        activeRowDebug,
        cursorCandidates,
      },
    };
  }

  let currentIdx = 0;
  if (cursor && activeRowBeatCount > 0) {
    let directHit = -1;
    let directDist = Infinity;
    for (let i = 0; i < activeRowBeatCount; i++) {
      const dist = Math.abs(activeRow.beats[i].x - cursor.x);
      if (dist <= 18 && dist < directDist) {
        directDist = dist;
        directHit = i;
      }
    }
    if (directHit !== -1) {
      currentIdx = directHit;
    } else {
      let passedIdx = -1;
      for (let i = 0; i < activeRowBeatCount; i++) {
        if (activeRow.beats[i].x <= cursor.x + 8) {
          passedIdx = i;
        }
      }
      currentIdx = passedIdx !== -1 ? passedIdx : 0;
    }
  }

  const simpleBeats = combinedBeats.map((b) => b.beat);
  const positions = solveSimplePositions(simpleBeats);

  const curSimple = simpleBeats[currentIdx] ?? null;
  const nextSimple = simpleBeats[currentIdx + 1] ?? null;
  const curPos = positions[currentIdx] ?? 1;
  const nextPos = positions[currentIdx + 1] ?? curPos;

  const current = curSimple ? fingerSimpleBeat(curSimple, curPos, stringCount) : null;
  const next = nextSimple ? fingerSimpleBeat(nextSimple, nextPos, stringCount) : null;
  const currentChord = guessChordName(curSimple, effectiveTuning);
  const nextChord = guessChordName(nextSimple, effectiveTuning);
  const muteInfo = analyzeSimpleMuteGuide(current, curSimple, effectiveTuning);

  return {
    status: cursor ? 'tracking' : 'waiting-cursor',
    current,
    next,
    currentChord,
    nextChord,
    muteInfo,
    stringCount,
    diagnostics: {
      svgCount,
      canvasCount,
      cursorFound: !!cursor,
      cursorStrategy: cursor?.strategy ?? 'none',
      cursorRect: cursor
        ? {
            x: Math.round(cursor.x),
            top: Math.round(cursor.top),
            height: Math.round(cursor.height),
            width: Math.round(cursor.width),
          }
        : null,
      rowCount: rows.length,
      stringCount,
      beatCount: activeRowBeatCount,
      currentBeatIndex: currentIdx,
      matchedTabLabel: true,
      sampleSvgSummary,
      activeRowDebug,
      cursorCandidates,
    },
  };
}
