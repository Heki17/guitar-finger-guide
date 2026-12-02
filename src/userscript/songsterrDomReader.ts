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

export interface PositionedBeat {
  x: number;
  beat: SimpleBeat;
}

export interface ReaderDiagnostics {
  svgCount: number;
  cursorFound: boolean;
  cursorStrategy: string;
  cursorRect: { x: number; top: number; height: number; width: number } | null;
  rowCount: number;
  stringCount: number;
  beatCount: number;
  currentBeatIndex: number;
  matchedTabLabel: boolean;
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
 * 画面上の Songsterr（または互換 SVG タブ譜）のアクティブな再生カーソルを探す。
 */
function findActiveCursor(): CursorHit | null {
  const strategies: Array<{ name: string; selector: string; maxWidth: number }> = [
    {
      name: 'songsterr-use-playhead',
      selector: 'use[href*="cursor-playhead"], use[xlink\\:href*="cursor-playhead"]',
      maxWidth: 40,
    },
    {
      name: 'songsterr-playhead-id',
      selector: '[id*="cursor-playhead"], [data-testid*="playhead" i], [data-testid*="cursor" i]',
      maxWidth: 48,
    },
    {
      name: 'alphatab-or-generic-cursor',
      selector: '.at-cursor-beat, [class*="playhead" i], [class*="cursor" i]',
      maxWidth: 80,
    },
    {
      name: 'svg-id-cursor',
      selector: 'svg [id*="cursor" i]',
      maxWidth: 80,
    },
  ];

  const vh = window.innerHeight;
  let best: (CursorHit & { score: number }) | null = null;

  for (let sIdx = 0; sIdx < strategies.length; sIdx++) {
    const st = strategies[sIdx];
    let nodes: NodeListOf<Element>;
    try {
      nodes = document.querySelectorAll(st.selector);
    } catch {
      continue;
    }

    for (const el of Array.from(nodes)) {
      if (el.closest('#sfg-overlay-host')) continue;
      if (!isElementVisible(el)) continue;

      const rect = el.getBoundingClientRect();
      if (rect.height < 22 || rect.height > 460) continue;
      if (rect.width > st.maxWidth) continue;

      // 画面内にあるカーソルを強く優先
      const inView = rect.bottom >= 0 && rect.top <= vh;
      const centerY = (rect.top + rect.bottom) / 2;
      const distFromMiddle = Math.abs(centerY - vh * 0.4);
      const thinBonus = rect.width <= 12 ? 30 : 0;
      const score = (10 - sIdx) * 100 + (inView ? 200 : 0) + thinBonus - distFromMiddle * 0.05;

      if (!best || score > best.score) {
        best = {
          element: el,
          x: rect.left + rect.width / 2,
          top: rect.top,
          bottom: rect.bottom,
          width: rect.width,
          height: rect.height,
          strategy: st.name,
          score,
        };
      }
    }

    if (best && sIdx <= 1) break;
  }

  return best;
}

/**
 * SVG の <path d="..."> から水平セグメントのローカル (x1, x2, y) を抽出する。
 * Songsterr は 6本の弦を 1つの <path d="M0 10 H400 M0 22 H400 ..."> で描画する場合がある。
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
      if (rect.width >= 35 && rect.height <= 3) {
        ys.push(rect.top + rect.height / 2);
      }
    }

    // 2. 細い水平 <rect>
    for (const r of Array.from(svg.querySelectorAll('rect'))) {
      const rect = r.getBoundingClientRect();
      if (rect.width >= 35 && rect.height > 0 && rect.height <= 2.8) {
        ys.push(rect.top + rect.height / 2);
      }
    }

    // 3. <path> (単線および複数水平線まとめ path)
    for (const p of Array.from(svg.querySelectorAll('path'))) {
      const rect = p.getBoundingClientRect();
      if (rect.width < 35) continue;
      if (rect.height <= 3) {
        ys.push(rect.top + rect.height / 2);
        continue;
      }
      const d = p.getAttribute('d');
      if (!d || d.length > 8000) continue;
      const segs = extractHorizontalSegmentsFromPathD(d);
      if (segs.length === 0) continue;

      const ctm = p.getScreenCTM();
      if (ctm) {
        for (const seg of segs) {
          const sx1 = ctm.a * seg.x1 + ctm.c * seg.y + ctm.e;
          const sx2 = ctm.a * seg.x2 + ctm.c * seg.y + ctm.e;
          const sy = ctm.b * seg.x1 + ctm.d * seg.y + ctm.f;
          if (Math.abs(sx2 - sx1) >= 35) {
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

  // ±2.2px 以内の Y をクラスタリング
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
    if (gap < 6 || gap > 30) {
      i++;
      continue;
    }

    const group = [ys[i], ys[i + 1]];
    let j = i + 2;
    while (j < ys.length && group.length < 8) {
      const nextGap = ys[j] - group[group.length - 1];
      if (Math.abs(nextGap - gap) <= Math.max(2.2, gap * 0.22)) {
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
  const s = raw.trim();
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
 * 1つのタブ段(同じ Y 帯に並ぶ SVG 群)から、弦 Y 座標と各拍のノートを抽出する。
 */
function parseTabRow(svgs: SVGSVGElement[]): TabRow | null {
  const rawYs = collectHorizontalLineYs(svgs);
  const groups = findEquallySpacedStaffGroups(rawYs);
  if (groups.length === 0) return null;

  // 各 SVG 内のテキスト要素を先に取得
  const textEntries: Array<{ text: string; cx: number; cy: number; rect: DOMRect }> = [];
  for (const svg of svgs) {
    for (const el of Array.from(svg.querySelectorAll('text'))) {
      const text = (el.textContent || '').trim();
      if (!text || text.length > 10) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      textEntries.push({
        text,
        cx: rect.left + rect.width / 2,
        cy: rect.top + rect.height / 2,
        rect,
      });
    }
  }

  // 五線譜 (5本) と TAB 譜 (6本等) が混在している場合、フレット数字が最も多く乗っているグループを選ぶ
  let bestGroup = groups[0];
  let bestScore = -1;

  for (const g of groups) {
    const gap = (g[g.length - 1] - g[0]) / (g.length - 1);
    const tol = gap * 0.45;
    let fretHits = 0;
    for (const t of textEntries) {
      if (!parseFretText(t.text)) continue;
      if (t.rect.height > gap * 1.9) continue; // 拍子記号など極端に大きい数字を除外
      if (g.some((sy) => Math.abs(t.cy - sy) <= tol)) {
        fretHits++;
      }
    }
    // 6弦グループ (ギター標準) には僅かなタイブレークボーナス
    const score = fretHits * 10 + (g.length === 6 ? 3 : g.length === 4 ? 1 : 0);
    if (score > bestScore) {
      bestScore = score;
      bestGroup = g;
    }
  }

  const stringYs = bestGroup;
  const stringGap = (stringYs[stringYs.length - 1] - stringYs[0]) / Math.max(1, stringYs.length - 1);
  const yTolerance = stringGap * 0.46;

  // パームミュート (P.M.) テキストの X 範囲を検出
  const pmRanges: Array<{ startX: number; endX: number }> = [];
  const topY = stringYs[0];
  const bottomY = stringYs[stringYs.length - 1];

  for (const t of textEntries) {
    if (/^p\.?\s*m\.?$/i.test(t.text) && t.cy < topY - 1 && t.cy > topY - stringGap * 4.5) {
      pmRanges.push({ startX: t.rect.left - 8, endX: t.rect.right + 160 });
    }
  }

  // 破線の水平線があれば P.M. の終端を伸ばす
  if (pmRanges.length > 0) {
    for (const svg of svgs) {
      for (const el of Array.from(svg.querySelectorAll('line, path'))) {
        const dash = el.getAttribute('stroke-dasharray') || window.getComputedStyle(el).strokeDasharray;
        if (!dash || dash === 'none') continue;
        const rect = el.getBoundingClientRect();
        if (rect.height <= 4 && rect.top < topY && rect.top > topY - stringGap * 4.5) {
          for (const range of pmRanges) {
            if (rect.left <= range.endX && rect.right >= range.startX) {
              range.endX = Math.max(range.endX, rect.right + 8);
            }
          }
        }
      }
    }
  }

  // フレット数字を弦インデックスにマッピング
  const rawNotes: Array<{ x: number; note: SimpleNote }> = [];
  for (const t of textEntries) {
    const parsed = parseFretText(t.text);
    if (!parsed) continue;
    if (t.rect.height > stringGap * 1.95) continue;

    let bestS = -1;
    let bestDist = Infinity;
    for (let s = 0; s < stringYs.length; s++) {
      const d = Math.abs(t.cy - stringYs[s]);
      if (d < bestDist) {
        bestDist = d;
        bestS = s;
      }
    }
    if (bestS === -1 || bestDist > yTolerance) continue;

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

  // 同じ X 座標 (縦列) のノートを 1 拍にまとめる
  rawNotes.sort((a, b) => a.x - b.x);
  const xThreshold = Math.max(9, stringGap * 0.7);
  const beats: PositionedBeat[] = [];

  for (const item of rawNotes) {
    const last = beats[beats.length - 1];
    if (last && Math.abs(item.x - last.x) <= xThreshold) {
      const existsSameString = last.beat.notes.some((n) => n.stringIndex === item.note.stringIndex);
      if (!existsSameString) {
        last.beat.notes.push(item.note);
        // X 中心を微調整
        last.x = (last.x * (last.beat.notes.length - 1) + item.x) / last.beat.notes.length;
      }
    } else {
      beats.push({
        x: item.x,
        beat: { notes: [item.note] },
      });
    }
  }

  const rects = svgs.map((s) => s.getBoundingClientRect());
  return {
    svgs,
    stringYs,
    stringGap,
    top: topY,
    bottom: bottomY,
    left: Math.min(...rects.map((r) => r.left)),
    right: Math.max(...rects.map((r) => r.right)),
    beats,
  };
}

/**
 * ページ上のタブ譜 SVG を「行 (同じ縦位置のグループ)」にまとめ、各行をパースする。
 */
function collectTabRows(): { rows: TabRow[]; svgCount: number } {
  const allSvgs = Array.from(document.querySelectorAll('svg')).filter((svg) => {
    if (svg.closest('#sfg-overlay-host')) return false;
    const rect = svg.getBoundingClientRect();
    return rect.width >= 60 && rect.height >= 40;
  });

  if (allSvgs.length === 0) return { rows: [], svgCount: 0 };

  // 縦方向の位置が近い SVG 同士を同じ「段 (Row)」としてグループ化
  const entries = allSvgs
    .map((svg) => ({ svg, rect: svg.getBoundingClientRect() }))
    .sort((a, b) => a.rect.top - b.rect.top || a.rect.left - b.rect.left);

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

  return { rows, svgCount: allSvgs.length };
}

function adjustTuningForStringCount(baseTuning: number[], stringCount: number): number[] {
  if (baseTuning.length === stringCount) return baseTuning;
  if (stringCount === 4) return [43, 38, 33, 28]; // 4弦ベース
  if (stringCount === 5) return [43, 38, 33, 28, 23]; // 5弦ベース
  if (stringCount === 7) return [64, 59, 55, 50, 45, 40, 35]; // 7弦ギター
  if (stringCount === 8) return [64, 59, 55, 50, 45, 40, 35, 30]; // 8弦ギター
  return baseTuning.slice(0, stringCount);
}

/**
 * 現在の Songsterr DOM スナップショットを読み取り、今と次の運指・ミュートガイドを返す。
 */
export function readSongsterrState(preferredTuning: number[]): SongsterrReadSnapshot {
  const cursor = findActiveCursor();
  const { rows, svgCount } = collectTabRows();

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
      const pad = r.stringGap * 3;
      const inVert = cursor.bottom >= r.top - pad && cursor.top <= r.bottom + pad;
      const midDist = Math.abs(cursorMidY - (r.top + r.bottom) / 2);
      if (inVert && midDist < bestRowDist) {
        bestRowDist = midDist;
        activeRowIdx = i;
      }
    }
    // 縦の重なりが僅かに外れていても最も近い行にフォールバック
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
    // カーソル未検出時は最初に音のある行を表示
    activeRowIdx = rows.findIndex((r) => r.beats.length > 0);
    if (activeRowIdx === -1) activeRowIdx = 0;
  }

  const activeRow = rows[activeRowIdx];
  const nextRow = rows[activeRowIdx + 1] ?? null;
  const stringCount = activeRow.stringYs.length;
  const effectiveTuning = adjustTuningForStringCount(preferredTuning, stringCount);

  // アクティブ行の拍 + 次行の先頭拍 (先読み用) を連結して DP に渡す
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
      },
    };
  }

  // カーソル位置から現在の拍インデックスを決定
  let currentIdx = 0;
  if (cursor && activeRowBeatCount > 0) {
    // 1. カーソル直下 (±14px) にある拍を最優先
    let directHit = -1;
    let directDist = Infinity;
    for (let i = 0; i < activeRowBeatCount; i++) {
      const dist = Math.abs(activeRow.beats[i].x - cursor.x);
      if (dist <= 16 && dist < directDist) {
        directDist = dist;
        directHit = i;
      }
    }
    if (directHit !== -1) {
      currentIdx = directHit;
    } else {
      // 2. カーソルより左 (すでに通過した直前の拍)
      let passedIdx = -1;
      for (let i = 0; i < activeRowBeatCount; i++) {
        if (activeRow.beats[i].x <= cursor.x + 6) {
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
    },
  };
}
