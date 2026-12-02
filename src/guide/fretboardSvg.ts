import type { Fingering, FingeredNote, MuteGuideInfo } from './core';

export const FINGER_COLORS: Record<number, string> = {
  1: '#3b82f6', // 人差し指
  2: '#22c55e', // 中指
  3: '#f59e0b', // 薬指
  4: '#ef4444', // 小指
};

export const FINGER_NAMES: Record<number, string> = {
  1: '人差し指',
  2: '中指',
  3: '薬指',
  4: '小指',
};

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const INLAYS = [3, 5, 7, 9, 15, 17, 19, 21];

const TOP = 26;
const FRET_W = 76;
const STRING_GAP = 30;
const DOT_R = 12;

const HEAD_X = 56;
const HEAD_W = 46;
const HEAD_CENTER_X = HEAD_X + HEAD_W / 2;
const NUT_X = HEAD_X + HEAD_W;
const NUT_W = 8;
const FRET_START_X = NUT_X + NUT_W;

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export interface FretboardRenderOptions {
  current: Fingering | null;
  next: Fingering | null;
  showNext: boolean;
  tuning: number[];
  muteInfo?: MuteGuideInfo;
}

/**
 * React 非依存でギター指板 SVG 文字列を生成する。
 * iPad / PC 向け Userscript の Shadow DOM 描画に使用。
 */
export function renderFretboardSvg({
  current,
  next,
  showNext,
  tuning,
  muteInfo,
}: FretboardRenderOptions): string {
  const stringCount = tuning.length || 6;

  const frets = [...(current?.notes ?? []), ...(showNext ? next?.notes ?? [] : [])]
    .filter((n) => n.fret > 0)
    .map((n) => n.fret);
  const minF = frets.length ? Math.min(...frets) : 1;
  const maxF = frets.length ? Math.max(...frets) : 5;
  const start = maxF <= 5 ? 1 : Math.max(1, minF - 1);
  const count = Math.max(5, maxF - start + 1);

  const boardWidth = count * FRET_W;
  const totalSvgWidth = FRET_START_X + boardWidth + 24;
  const boardH = (stringCount - 1) * STRING_GAP + 24;
  const totalSvgHeight = TOP + boardH + 34;

  const yOf = (s: number) => TOP + s * STRING_GAP;
  const xOf = (fret: number) =>
    fret <= 0 ? HEAD_CENTER_X : FRET_START_X + (fret - start + 0.5) * FRET_W;
  const boardBottom = yOf(stringCount - 1);

  const renderNote = (n: FingeredNote, kind: 'current' | 'next'): string => {
    const y = yOf(n.stringIndex);
    const x = xOf(n.fret);
    const isNext = kind === 'next';
    const cls = isNext ? 'is-next' : 'is-current';

    if (n.finger === -1) {
      const advice =
        kind === 'current' ? muteInfo?.stringAdvices.find((a) => a.stringIndex === n.stringIndex) : null;
      const badgeText = advice
        ? advice.method === 'thumb'
          ? '親指'
          : advice.method === 'pad'
          ? '腹'
          : advice.method === 'tip'
          ? '指先'
          : ''
        : '';

      const pill =
        !isNext && badgeText
          ? `<g class="mute-hint-pill">
              <rect x="${x - 14}" y="${y - DOT_R - 11}" width="28" height="12" rx="3" fill="#991b1b" stroke="#f87171" stroke-width="0.8"/>
              <text x="${x}" y="${y - DOT_R - 2.5}" text-anchor="middle" fill="#ffffff" font-size="9" font-weight="700" pointer-events="none">${escapeXml(badgeText)}</text>
            </g>`
          : '';

      return `<g class="${cls}">
        <title>${escapeXml(advice?.detailAdvice ?? 'この弦は弾かない(消音)')}</title>
        <circle cx="${x}" cy="${y}" r="${isNext ? DOT_R + 1 : DOT_R}" fill="${isNext ? 'none' : '#7f1d1d'}" stroke="#ef4444" stroke-width="${isNext ? 2 : 1.5}" ${isNext ? 'stroke-dasharray="3 3"' : ''}/>
        <text x="${x}" y="${y + 4.5}" text-anchor="middle" fill="${isNext ? '#ef4444' : '#ffffff'}" font-size="13" font-weight="800" pointer-events="none">✕</text>
        ${pill}
      </g>`;
    }

    if (n.finger === 0) {
      return `<g class="${cls}">
        <circle cx="${x}" cy="${y}" r="${isNext ? DOT_R + 1 : DOT_R}" fill="${isNext ? 'none' : '#0f172a'}" stroke="#38bdf8" stroke-width="${isNext ? 2 : 2.5}" ${isNext ? 'stroke-dasharray="3 3"' : ''}/>
        <text x="${x}" y="${y + 4.5}" text-anchor="middle" fill="#38bdf8" font-size="12" font-weight="800" pointer-events="none">0</text>
      </g>`;
    }

    const color = FINGER_COLORS[n.finger] ?? '#3b82f6';
    const label = !isNext
      ? `<text x="${x}" y="${y + 4.5}" text-anchor="middle" class="finger-num">${n.finger}</text>`
      : `<text x="${x + DOT_R + 6}" y="${y - DOT_R + 2}" text-anchor="middle" class="finger-num-next" fill="${color}">${n.finger}</text>`;

    return `<g class="${cls}">
      <circle cx="${x}" cy="${y}" r="${isNext ? DOT_R + 2 : DOT_R}" fill="${isNext ? 'none' : color}" stroke="${color}" stroke-width="${isNext ? 2 : 0}" ${isNext ? 'stroke-dasharray="4 3"' : ''} opacity="${n.sustained && !isNext ? 0.6 : 1}"/>
      ${label}
    </g>`;
  };

  const inlays = Array.from({ length: count }, (_, i) => start + i)
    .map((f) => {
      if (f % 12 === 0) {
        return `<g>
          <circle cx="${xOf(f)}" cy="${yOf(1.5)}" r="4.5" fill="#e5ded0" opacity="0.6"/>
          <circle cx="${xOf(f)}" cy="${yOf(stringCount - 2.5)}" r="4.5" fill="#e5ded0" opacity="0.6"/>
        </g>`;
      }
      if (INLAYS.includes(f)) {
        return `<circle cx="${xOf(f)}" cy="${(TOP + boardBottom) / 2}" r="4.5" fill="#e5ded0" opacity="0.5"/>`;
      }
      return '';
    })
    .join('');

  const fretLines = Array.from({ length: count + 1 }, (_, i) => {
    const fx = FRET_START_X + i * FRET_W;
    return `<line x1="${fx}" x2="${fx}" y1="${TOP - 12}" y2="${TOP - 12 + boardH}" stroke="#a3a3a3" stroke-width="${i === 0 ? 3 : 2}"/>`;
  }).join('');

  const strings = Array.from({ length: stringCount }, (_, s) => {
    const y = yOf(s);
    const isMuted =
      !!current?.notes.some((n) => n.stringIndex === s && n.finger === -1) &&
      !current?.notes.some((n) => n.stringIndex === s && n.finger >= 0);
    const thickness = 1.2 + (s / Math.max(1, stringCount - 1)) * 2.2;
    const stringColor = isMuted ? '#991b1b' : s < 3 ? '#e2e8f0' : '#cbd5e1';
    const noteLabel = NOTE_NAMES[(tuning[s] ?? 0) % 12];
    return `<g class="${isMuted ? 'is-muted-string' : ''}">
      <line x1="${HEAD_X}" x2="${FRET_START_X + boardWidth}" y1="${y}" y2="${y}" stroke="${stringColor}" stroke-width="${thickness}" ${isMuted ? 'stroke-dasharray="6 4"' : ''} opacity="${isMuted ? 0.65 : 1}"/>
      <line x1="${HEAD_X}" x2="${FRET_START_X + boardWidth}" y1="${y + 1}" y2="${y + 1}" stroke="#000000" stroke-width="0.8" opacity="0.3"/>
      <text x="${HEAD_X - 12}" y="${y + 4}" text-anchor="end" class="string-label">${s + 1} <tspan fill="${isMuted ? '#f87171' : '#64748b'}">${noteLabel}</tspan></text>
    </g>`;
  }).join('');

  const fretLabels = Array.from({ length: count }, (_, i) => {
    const f = start + i;
    return `<text x="${xOf(f)}" y="${TOP + boardH + 16}" text-anchor="middle" class="fret-label">${f}</text>`;
  }).join('');

  const nextBarre =
    showNext && next?.barre
      ? `<rect x="${xOf(next.barre.fret) - DOT_R - 2}" y="${yOf(next.barre.fromString) - DOT_R - 2}" width="${(DOT_R + 2) * 2}" height="${yOf(next.barre.toString) - yOf(next.barre.fromString) + (DOT_R + 2) * 2}" rx="${DOT_R + 2}" fill="none" stroke="${FINGER_COLORS[1]}" stroke-width="2" stroke-dasharray="4 3"/>`
      : '';

  const curBarre = current?.barre
    ? `<rect x="${xOf(current.barre.fret) - DOT_R}" y="${yOf(current.barre.fromString) - DOT_R}" width="${DOT_R * 2}" height="${yOf(current.barre.toString) - yOf(current.barre.fromString) + DOT_R * 2}" rx="${DOT_R}" fill="${FINGER_COLORS[1]}" opacity="0.88"/>`
    : '';

  const nextNotes = showNext && next ? next.notes.map((n) => renderNote(n, 'next')).join('') : '';
  const curNotes = current ? current.notes.map((n) => renderNote(n, 'current')).join('') : '';

  const pmBadge = muteInfo?.isPalmMute
    ? `<g transform="translate(${Math.max(FRET_START_X + 20, FRET_START_X + boardWidth - 120)}, 4)">
        <rect x="0" y="0" width="120" height="18" rx="9" fill="#78350f" stroke="#f59e0b" stroke-width="1.2"/>
        <text x="60" y="13" text-anchor="middle" fill="#fef3c7" font-size="10" font-weight="800" pointer-events="none">🖐️ P.M. 右手ミュート</text>
      </g>`
    : '';

  const deadBadge = muteInfo?.isAllDead
    ? `<g transform="translate(${Math.max(FRET_START_X + 20, FRET_START_X + boardWidth - 130)}, 4)">
        <rect x="0" y="0" width="130" height="18" rx="9" fill="#7f1d1d" stroke="#ef4444" stroke-width="1.2"/>
        <text x="65" y="13" text-anchor="middle" fill="#ffffff" font-size="10" font-weight="800" pointer-events="none">⚡ ブラッシング (全弦)</text>
      </g>`
    : '';

  return `<svg class="fretboard" viewBox="0 0 ${totalSvgWidth} ${totalSvgHeight}" preserveAspectRatio="xMidYMid meet">
    <defs>
      <linearGradient id="fgWood" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="#2e1f17"/>
        <stop offset="50%" stop-color="#3d2a1f"/>
        <stop offset="100%" stop-color="#2e1f17"/>
      </linearGradient>
      <linearGradient id="fgHead" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="#1e140f"/>
        <stop offset="100%" stop-color="#2a1b14"/>
      </linearGradient>
    </defs>
    <rect x="${HEAD_X}" y="${TOP - 12}" width="${HEAD_W}" height="${boardH}" rx="4" fill="url(#fgHead)" stroke="#4a3728" stroke-width="1"/>
    <rect x="${FRET_START_X}" y="${TOP - 12}" width="${boardWidth}" height="${boardH}" fill="url(#fgWood)" stroke="#4a3728" stroke-width="1"/>
    <rect x="${NUT_X}" y="${TOP - 12}" width="${NUT_W}" height="${boardH}" rx="2" fill="#eae3d2" stroke="#b8ac96" stroke-width="1"/>
    <line x1="${HEAD_X}" x2="${FRET_START_X + boardWidth}" y1="${TOP - 12}" y2="${TOP - 12}" stroke="#c9bea9" stroke-width="2"/>
    <line x1="${HEAD_X}" x2="${FRET_START_X + boardWidth}" y1="${TOP - 12 + boardH}" y2="${TOP - 12 + boardH}" stroke="#c9bea9" stroke-width="2"/>
    ${inlays}
    ${fretLines}
    ${strings}
    <text x="${HEAD_CENTER_X}" y="${TOP + boardH + 16}" text-anchor="middle" class="fret-label-zero">0</text>
    ${fretLabels}
    ${nextBarre}
    ${nextNotes}
    ${curBarre}
    ${curNotes}
    ${pmBadge}
    ${deadBadge}
  </svg>`;
}
