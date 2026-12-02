/**
 * フレームワーク・alphaTab 非依存の共通運指・ミュート・コード推定コア。
 * Web アプリ本体と iPad/PC 向け Songsterr Userscript オーバーレイの両方で利用する。
 */

/** 1=人差し指, 2=中指, 3=薬指, 4=小指, 0=開放弦, -1=ミュート(×) */
export type Finger = -1 | 0 | 1 | 2 | 3 | 4;

export interface SimpleNote {
  /** 表示用の弦インデックス (0 = 1弦 / 最高音弦, stringCount - 1 = 最低音弦) */
  stringIndex: number;
  fret: number;
  isDead?: boolean;
  isPalmMute?: boolean;
  isTieDestination?: boolean;
  /** 譜面側で明示指定された運指 (1〜4) */
  scoreFinger?: number;
}

export interface SimpleBeat {
  notes: SimpleNote[];
  isRest?: boolean;
  chordLabel?: string;
}

export interface FingeredNote {
  /** 表示用の弦インデックス (0 = 1弦 / 最高音弦) */
  stringIndex: number;
  fret: number;
  finger: Finger;
  fromScore: boolean;
  sustained: boolean;
  isDead?: boolean;
  isPalmMute?: boolean;
}

export interface Barre {
  fret: number;
  /** 表示用弦インデックスの範囲 (含む, fromString <= toString) */
  fromString: number;
  toString: number;
}

export interface Fingering {
  notes: FingeredNote[];
  barre: Barre | null;
  /** 人差し指が担当するフレット (ポジション) */
  position: number;
  stringCount: number;
  hasPalmMute?: boolean;
  isAllDead?: boolean;
}

export type MuteMethod = 'thumb' | 'tip' | 'pad' | 'brushing' | 'palm' | 'general';

export interface StringMuteAdvice {
  stringIndex: number;
  stringNumber: number;
  method: MuteMethod;
  badge: string;
  shortAdvice: string;
  detailAdvice: string;
}

export interface MuteGuideInfo {
  hasMutedStrings: boolean;
  isPalmMute: boolean;
  isAllDead: boolean;
  stringAdvices: StringMuteAdvice[];
  summary: string;
}

export const STANDARD_GUITAR_TUNING = [64, 59, 55, 50, 45, 40]; // E4 B3 G3 D3 A2 E2 (1弦→6弦)
export const DROP_D_TUNING = [64, 59, 55, 50, 45, 38];
export const HALF_STEP_DOWN_TUNING = [63, 58, 54, 49, 44, 39];
export const STANDARD_BASS_TUNING = [43, 38, 33, 28]; // G2 D2 A1 E1 (1弦→4弦)

const MAX_FRET = 24;
const CHORD_NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

const CHORD_TEMPLATES: { suffix: string; intervals: number[] }[] = [
  { suffix: '', intervals: [0, 4, 7] },
  { suffix: 'm', intervals: [0, 3, 7] },
  { suffix: '7', intervals: [0, 4, 7, 10] },
  { suffix: 'm7', intervals: [0, 3, 7, 10] },
  { suffix: 'maj7', intervals: [0, 4, 7, 11] },
  { suffix: 'sus4', intervals: [0, 5, 7] },
  { suffix: 'sus2', intervals: [0, 2, 7] },
  { suffix: 'add9', intervals: [0, 2, 4, 7] },
  { suffix: '6', intervals: [0, 4, 7, 9] },
  { suffix: 'm6', intervals: [0, 3, 7, 9] },
  { suffix: 'dim', intervals: [0, 3, 6] },
  { suffix: 'aug', intervals: [0, 4, 8] },
  { suffix: 'm7b5', intervals: [0, 3, 6, 10] },
  { suffix: '7sus4', intervals: [0, 5, 7, 10] },
  { suffix: '5', intervals: [0, 7] },
  { suffix: '', intervals: [0, 4] },
  { suffix: 'm', intervals: [0, 3] },
  { suffix: '7', intervals: [0, 4, 10] },
];

function frettedNotesOf(beat: SimpleBeat): SimpleNote[] {
  if (beat.isRest) return [];
  return beat.notes.filter((n) => n.fret > 0 && !n.isDead);
}

/**
 * ポジション p (人差し指のフレット) で 1 拍分の運指を決める。
 */
export function fingerSimpleBeat(beat: SimpleBeat, p: number, stringCount: number): Fingering {
  const all = beat.isRest ? [] : beat.notes.filter((n) => n.fret >= 0 || n.isDead);
  const result: FingeredNote[] = [];
  const hasPalmMute = all.some((n) => n.isPalmMute);
  const isAllDead = all.length > 0 && all.every((n) => n.isDead);

  for (const n of all) {
    if (n.isDead) {
      result.push({
        stringIndex: n.stringIndex,
        fret: Math.max(0, n.fret),
        finger: -1,
        fromScore: false,
        sustained: false,
        isDead: true,
        isPalmMute: !!n.isPalmMute,
      });
    } else if (n.fret === 0) {
      result.push({
        stringIndex: n.stringIndex,
        fret: 0,
        finger: 0,
        fromScore: false,
        sustained: !!n.isTieDestination,
        isDead: false,
        isPalmMute: !!n.isPalmMute,
      });
    }
  }

  // 低フレット → 低音弦 (stringIndex が大きい) の順
  const fretted = frettedNotesOf(beat).sort((a, b) => a.fret - b.fret || b.stringIndex - a.stringIndex);
  let barre: Barre | null = null;

  if (fretted.length > 0) {
    const minFret = fretted[0].fret;
    const atMin = fretted.filter((n) => n.fret === minFret);
    const minIdx = Math.min(...atMin.map((n) => n.stringIndex)); // 高音側
    const maxIdx = Math.max(...atMin.map((n) => n.stringIndex)); // 低音側
    const higherBetween = fretted.some(
      (n) => n.fret > minFret && n.stringIndex > minIdx && n.stringIndex < maxIdx
    );
    const isBarre = atMin.length >= 2 && (higherBetween || fretted.length > 4);

    const assigned = new Map<SimpleNote, number>();
    if (isBarre) {
      barre = {
        fret: minFret,
        fromString: minIdx,
        toString: maxIdx,
      };
      atMin.forEach((n) => assigned.set(n, 1));
      let last = 1;
      for (const n of fretted) {
        if (assigned.has(n)) continue;
        const desired = Math.min(4, Math.max(2, n.fret - minFret + 1));
        const f = Math.min(4, Math.max(desired, last + 1));
        assigned.set(n, f);
        last = f;
      }
    } else {
      let last = 0;
      let lastFret = -1;
      for (const n of fretted) {
        const desired = Math.min(4, Math.max(1, n.fret - p + 1));
        let f = Math.max(desired, last + 1);
        if (f > 4) f = n.fret === lastFret ? last : 4;
        assigned.set(n, f);
        last = f;
        lastFret = n.fret;
      }
    }

    for (const n of fretted) {
      const scoreFinger = n.scoreFinger ?? 0;
      const fromScore = scoreFinger >= 1 && scoreFinger <= 4;
      result.push({
        stringIndex: n.stringIndex,
        fret: n.fret,
        finger: (fromScore ? scoreFinger : assigned.get(n)!) as Finger,
        fromScore,
        sustained: !!n.isTieDestination,
        isDead: false,
        isPalmMute: !!n.isPalmMute,
      });
    }
  }

  // 和音 (2音以上) のとき、弾かない弦にミュート (finger: -1) を補う
  if (all.length >= 2) {
    const playedStrings = new Set(result.map((r) => r.stringIndex));
    for (let s = 0; s < stringCount; s++) {
      if (!playedStrings.has(s)) {
        result.push({
          stringIndex: s,
          fret: 0,
          finger: -1,
          fromScore: false,
          sustained: false,
          isDead: false,
          isPalmMute: false,
        });
      }
    }
  }

  return { notes: result, barre, position: p, stringCount, hasPalmMute, isAllDead };
}

function positionCandidates(notes: SimpleNote[]): number[] {
  const frets = notes.map((n) => n.fret);
  const min = Math.min(...frets);
  const max = Math.max(...frets);
  if (max - min > 3) return [min];
  const out: number[] = [];
  for (let p = Math.max(1, max - 3); p <= min; p++) out.push(p);
  return out;
}

/**
 * 拍列に対して手の移動量が最小になるポジション列を DP で求める。
 */
export function solveSimplePositions(beats: SimpleBeat[]): number[] {
  const indexed = beats
    .map((b, idx) => ({ idx, notes: frettedNotesOf(b) }))
    .filter((x) => x.notes.length > 0);
  const result = new Array<number>(beats.length).fill(1);
  if (indexed.length === 0) return result;

  const N = MAX_FRET + 1;
  let cost = new Array<number>(N).fill(Infinity);
  const back: Int8Array[] = [];

  const localCost = (p: number, notes: SimpleNote[]) => 0.15 * (Math.min(...notes.map((n) => n.fret)) - p);

  for (const p of positionCandidates(indexed[0].notes)) {
    if (p >= 0 && p < N) cost[p] = localCost(p, indexed[0].notes);
  }
  back.push(new Int8Array(N).fill(-1));

  for (let i = 1; i < indexed.length; i++) {
    const next = new Array<number>(N).fill(Infinity);
    const bk = new Int8Array(N).fill(-1);
    for (const p of positionCandidates(indexed[i].notes)) {
      if (p < 0 || p >= N) continue;
      for (let q = 0; q < N; q++) {
        if (cost[q] === Infinity) continue;
        const move = Math.abs(p - q);
        const c = cost[q] + move + (move > 0 ? 0.5 : 0) + localCost(p, indexed[i].notes);
        if (c < next[p]) {
          next[p] = c;
          bk[p] = q;
        }
      }
    }
    cost = next;
    back.push(bk);
  }

  let bestP = 1;
  let bestCost = Infinity;
  for (let q = 0; q < N; q++) {
    if (cost[q] < bestCost) {
      bestCost = cost[q];
      bestP = q;
    }
  }

  const solvedMap = new Map<number, number>();
  let p = bestP;
  for (let i = indexed.length - 1; i >= 0; i--) {
    solvedMap.set(indexed[i].idx, p >= 1 ? p : 1);
    p = back[i][p];
  }

  let lastP = 1;
  for (let i = 0; i < beats.length; i++) {
    const sp = solvedMap.get(i);
    if (sp !== undefined) lastP = sp;
    result[i] = lastP;
  }
  return result;
}

/**
 * 構成音からコード名を推定する
 */
export function guessChordName(beat: SimpleBeat | null, tuning: number[]): string | null {
  if (!beat || beat.isRest) return null;
  if (beat.chordLabel) return beat.chordLabel;

  const notes = beat.notes.filter((n) => !n.isDead && n.fret >= 0 && n.stringIndex >= 0 && n.stringIndex < tuning.length);
  if (notes.length < 2) return null;

  const pitches = notes.map((n) => tuning[n.stringIndex] + n.fret).sort((a, b) => a - b);
  const pcs = [...new Set(pitches.map((p) => p % 12))];
  if (pcs.length < 2) return null;
  const bass = pitches[0] % 12;

  const sameSet = (a: number[], b: number[]) => a.length === b.length && a.every((x) => b.includes(x));
  const roots = [bass, ...pcs.filter((p) => p !== bass)];
  for (const t of CHORD_TEMPLATES) {
    for (const root of roots) {
      const rel = pcs.map((p) => (p - root + 12) % 12);
      if (sameSet(rel, t.intervals)) {
        const name = CHORD_NOTE_NAMES[root] + t.suffix;
        return root === bass ? name : `${name}/${CHORD_NOTE_NAMES[bass]}`;
      }
    }
  }
  return null;
}

/**
 * 押弦状態から初心者向けミュートガイド情報を生成する
 */
export function analyzeSimpleMuteGuide(
  fingering: Fingering | null,
  beat: SimpleBeat | null,
  tuning: number[]
): MuteGuideInfo {
  if (!fingering || !beat || beat.isRest) {
    return {
      hasMutedStrings: false,
      isPalmMute: false,
      isAllDead: false,
      stringAdvices: [],
      summary: beat?.isRest ? '休符です。左手を軽く弦に乗せて全弦を消音しましょう。' : '演奏指示を待機中…',
    };
  }

  const stringCount = fingering.stringCount || tuning.length || 6;
  const notes = fingering.notes;
  const mutedNotes = notes.filter((n) => n.finger === -1);
  const soundingNotes = notes.filter((n) => n.finger >= 0);

  const isPalmMute = beat.notes.some((n) => n.isPalmMute) || !!fingering.hasPalmMute;
  const isAllDead = beat.notes.length > 0 && beat.notes.every((n) => n.isDead) && soundingNotes.length === 0;

  if (isAllDead) {
    const stringAdvices: StringMuteAdvice[] = Array.from({ length: stringCount }, (_, i) => ({
      stringIndex: i,
      stringNumber: i + 1,
      method: 'brushing',
      badge: 'ブラッシング',
      shortAdvice: '弦を浮かせたまま触れる',
      detailAdvice: 'フレットを押さえ込まず、指を軽く弦全体に乗せてチャカチャカとリズムを刻みます。',
    }));

    return {
      hasMutedStrings: true,
      isPalmMute: false,
      isAllDead: true,
      stringAdvices,
      summary: '【左手ブラッシング】弦全体に指を軽く触れたままストローク（チャカ音）',
    };
  }

  const stringAdvices: StringMuteAdvice[] = [];
  const soundingIndices = soundingNotes.map((n) => n.stringIndex);
  const minSounding = soundingIndices.length > 0 ? Math.min(...soundingIndices) : -1;
  const maxSounding = soundingIndices.length > 0 ? Math.max(...soundingIndices) : -1;

  const indexFingerNote = soundingNotes.find((n) => n.finger === 1);
  const lowestSoundingNote = soundingNotes.find((n) => n.stringIndex === maxSounding);

  for (const n of mutedNotes) {
    const sIdx = n.stringIndex;
    const strNum = sIdx + 1;

    if (sIdx === stringCount - 1) {
      if (lowestSoundingNote && lowestSoundingNote.finger === 3) {
        stringAdvices.push({
          stringIndex: sIdx,
          stringNumber: strNum,
          method: 'thumb',
          badge: '親指(T) / 薬指先',
          shortAdvice: '親指または薬指の先端で触れる',
          detailAdvice: `${strNum}弦は親指を上から回して触れるか、隣の弦を押さえる薬指の先を軽く当てて消音します。`,
        });
      } else {
        stringAdvices.push({
          stringIndex: sIdx,
          stringNumber: strNum,
          method: 'thumb',
          badge: '親指(T)',
          shortAdvice: '親指で上から触れる',
          detailAdvice: `親指をネックの上から軽く${strNum}弦に乗せて消音します。`,
        });
      }
    } else if (sIdx === stringCount - 2 && sIdx > maxSounding) {
      stringAdvices.push({
        stringIndex: sIdx,
        stringNumber: strNum,
        method: 'thumb',
        badge: '親指(T)',
        shortAdvice: '親指で触れるか弾かない',
        detailAdvice: `${strNum}弦は親指の先端で軽く触れるか、高音側の弦を狙ってピッキングします。`,
      });
    } else if (sIdx === stringCount - 2 && maxSounding === stringCount - 1) {
      stringAdvices.push({
        stringIndex: sIdx,
        stringNumber: strNum,
        method: 'pad',
        badge: '指の腹',
        shortAdvice: `${stringCount}弦を押さえる指の腹で触れる`,
        detailAdvice: `${stringCount}弦を押さえている指の腹を少し寝かせて${strNum}弦に触れ、消音します。`,
      });
    } else if (sIdx > minSounding && sIdx < maxSounding) {
      stringAdvices.push({
        stringIndex: sIdx,
        stringNumber: strNum,
        method: 'pad',
        badge: '指の腹',
        shortAdvice: '低音弦側の指の腹で触れる',
        detailAdvice: `低音側の弦を押さえている指の腹を寝かせて${strNum}弦に触れさせ、雑音をカットします。`,
      });
    } else if (sIdx < minSounding) {
      if (indexFingerNote) {
        stringAdvices.push({
          stringIndex: sIdx,
          stringNumber: strNum,
          method: 'pad',
          badge: '人差し指の腹',
          shortAdvice: '人差し指を寝かせて触れる',
          detailAdvice: `人差し指の腹を自然に寝かせて${strNum}弦に軽く触れておきます。`,
        });
      } else {
        stringAdvices.push({
          stringIndex: sIdx,
          stringNumber: strNum,
          method: 'pad',
          badge: '指の腹',
          shortAdvice: '空いている指の腹で触れる',
          detailAdvice: `${strNum}弦には指の腹を軽く添えて、不要な共鳴を防ぎます。`,
        });
      }
    } else {
      stringAdvices.push({
        stringIndex: sIdx,
        stringNumber: strNum,
        method: 'general',
        badge: '✕ 消音',
        shortAdvice: '近接する指で触れて消音',
        detailAdvice: `${strNum}弦は近くの指の側面や腹で軽く触れて消音してください。`,
      });
    }
  }

  let summary = '';
  if (isPalmMute) {
    summary = '【P.M. 右手ミュート】右手のひらの付け根をブリッジ付近に乗せてピッキング';
  } else if (stringAdvices.length > 0) {
    const badges = stringAdvices.map((a) => `${a.stringNumber}弦(${a.badge})`).join('、');
    summary = `【ミュート】${badges} を消音して音の濁りを防ぎます`;
  } else {
    summary = '【全弦発音】ミュートなし。押さえた弦や開放弦をきれいに響かせましょう。';
  }

  return {
    hasMutedStrings: stringAdvices.length > 0,
    isPalmMute,
    isAllDead,
    stringAdvices,
    summary,
  };
}
