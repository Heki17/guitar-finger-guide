// ==UserScript==
// @name         Songsterr Finger Guide (iPad / PC)
// @namespace    https://guitar-finger-guide.vercel.app/
// @version      0.5.0
// @description  Songsterr のタブ譜に初心者向けの押さえる指ガイド・ミュートガイド（親指/指の腹/P.M./ブラッシング）を重ねて表示します。
// @author       Finger Guide
// @match        https://www.songsterr.com/*
// @match        https://songsterr.com/*
// @grant        none
// @run-at       document-idle
// @downloadURL  https://guitar-finger-guide.vercel.app/songsterr-finger-guide.user.js
// @updateURL    https://guitar-finger-guide.vercel.app/songsterr-finger-guide.user.js
// ==/UserScript==

(function() {
  "use strict";
  const STANDARD_GUITAR_TUNING = [64, 59, 55, 50, 45, 40];
  const DROP_D_TUNING = [64, 59, 55, 50, 45, 38];
  const HALF_STEP_DOWN_TUNING = [63, 58, 54, 49, 44, 39];
  const STANDARD_BASS_TUNING = [43, 38, 33, 28];
  const MAX_FRET = 24;
  const CHORD_NOTE_NAMES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
  const CHORD_TEMPLATES = [
    { suffix: "", intervals: [0, 4, 7] },
    { suffix: "m", intervals: [0, 3, 7] },
    { suffix: "7", intervals: [0, 4, 7, 10] },
    { suffix: "m7", intervals: [0, 3, 7, 10] },
    { suffix: "maj7", intervals: [0, 4, 7, 11] },
    { suffix: "sus4", intervals: [0, 5, 7] },
    { suffix: "sus2", intervals: [0, 2, 7] },
    { suffix: "add9", intervals: [0, 2, 4, 7] },
    { suffix: "6", intervals: [0, 4, 7, 9] },
    { suffix: "m6", intervals: [0, 3, 7, 9] },
    { suffix: "dim", intervals: [0, 3, 6] },
    { suffix: "aug", intervals: [0, 4, 8] },
    { suffix: "m7b5", intervals: [0, 3, 6, 10] },
    { suffix: "7sus4", intervals: [0, 5, 7, 10] },
    { suffix: "5", intervals: [0, 7] },
    { suffix: "", intervals: [0, 4] },
    { suffix: "m", intervals: [0, 3] },
    { suffix: "7", intervals: [0, 4, 10] }
  ];
  function frettedNotesOf(beat) {
    if (beat.isRest) return [];
    return beat.notes.filter((n) => n.fret > 0 && !n.isDead);
  }
  function fingerSimpleBeat(beat, p, stringCount) {
    const all = beat.isRest ? [] : beat.notes.filter((n) => n.fret >= 0 || n.isDead);
    const result = [];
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
          isPalmMute: !!n.isPalmMute
        });
      } else if (n.fret === 0) {
        result.push({
          stringIndex: n.stringIndex,
          fret: 0,
          finger: 0,
          fromScore: false,
          sustained: !!n.isTieDestination,
          isDead: false,
          isPalmMute: !!n.isPalmMute
        });
      }
    }
    const fretted = frettedNotesOf(beat).sort((a, b) => a.fret - b.fret || b.stringIndex - a.stringIndex);
    let barre = null;
    if (fretted.length > 0) {
      const minFret = fretted[0].fret;
      const atMin = fretted.filter((n) => n.fret === minFret);
      const minIdx = Math.min(...atMin.map((n) => n.stringIndex));
      const maxIdx = Math.max(...atMin.map((n) => n.stringIndex));
      const higherBetween = fretted.some(
        (n) => n.fret > minFret && n.stringIndex > minIdx && n.stringIndex < maxIdx
      );
      const isBarre = atMin.length >= 2 && (higherBetween || fretted.length > 4);
      const assigned = /* @__PURE__ */ new Map();
      if (isBarre) {
        barre = {
          fret: minFret,
          fromString: minIdx,
          toString: maxIdx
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
          finger: fromScore ? scoreFinger : assigned.get(n),
          fromScore,
          sustained: !!n.isTieDestination,
          isDead: false,
          isPalmMute: !!n.isPalmMute
        });
      }
    }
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
            isPalmMute: false
          });
        }
      }
    }
    return { notes: result, barre, position: p, stringCount, hasPalmMute, isAllDead };
  }
  function positionCandidates(notes) {
    const frets = notes.map((n) => n.fret);
    const min = Math.min(...frets);
    const max = Math.max(...frets);
    if (max - min > 3) return [min];
    const out = [];
    for (let p = Math.max(1, max - 3); p <= min; p++) out.push(p);
    return out;
  }
  function solveSimplePositions(beats) {
    const indexed = beats.map((b, idx) => ({ idx, notes: frettedNotesOf(b) })).filter((x) => x.notes.length > 0);
    const result = new Array(beats.length).fill(1);
    if (indexed.length === 0) return result;
    const N = MAX_FRET + 1;
    let cost = new Array(N).fill(Infinity);
    const back = [];
    const localCost = (p2, notes) => 0.15 * (Math.min(...notes.map((n) => n.fret)) - p2);
    for (const p2 of positionCandidates(indexed[0].notes)) {
      if (p2 >= 0 && p2 < N) cost[p2] = localCost(p2, indexed[0].notes);
    }
    back.push(new Int8Array(N).fill(-1));
    for (let i = 1; i < indexed.length; i++) {
      const next = new Array(N).fill(Infinity);
      const bk = new Int8Array(N).fill(-1);
      for (const p2 of positionCandidates(indexed[i].notes)) {
        if (p2 < 0 || p2 >= N) continue;
        for (let q = 0; q < N; q++) {
          if (cost[q] === Infinity) continue;
          const move = Math.abs(p2 - q);
          const c = cost[q] + move + (move > 0 ? 0.5 : 0) + localCost(p2, indexed[i].notes);
          if (c < next[p2]) {
            next[p2] = c;
            bk[p2] = q;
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
    const solvedMap = /* @__PURE__ */ new Map();
    let p = bestP;
    for (let i = indexed.length - 1; i >= 0; i--) {
      solvedMap.set(indexed[i].idx, p >= 1 ? p : 1);
      p = back[i][p];
    }
    let lastP = 1;
    for (let i = 0; i < beats.length; i++) {
      const sp = solvedMap.get(i);
      if (sp !== void 0) lastP = sp;
      result[i] = lastP;
    }
    return result;
  }
  function guessChordName(beat, tuning) {
    if (!beat || beat.isRest) return null;
    if (beat.chordLabel) return beat.chordLabel;
    const notes = beat.notes.filter((n) => !n.isDead && n.fret >= 0 && n.stringIndex >= 0 && n.stringIndex < tuning.length);
    if (notes.length < 2) return null;
    const pitches = notes.map((n) => tuning[n.stringIndex] + n.fret).sort((a, b) => a - b);
    const pcs = [...new Set(pitches.map((p) => p % 12))];
    if (pcs.length < 2) return null;
    const bass = pitches[0] % 12;
    const sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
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
  function analyzeSimpleMuteGuide(fingering, beat, tuning) {
    if (!fingering || !beat || beat.isRest) {
      return {
        hasMutedStrings: false,
        isPalmMute: false,
        isAllDead: false,
        stringAdvices: [],
        summary: beat?.isRest ? "休符です。左手を軽く弦に乗せて全弦を消音しましょう。" : "演奏指示を待機中…"
      };
    }
    const stringCount = fingering.stringCount || tuning.length || 6;
    const notes = fingering.notes;
    const mutedNotes = notes.filter((n) => n.finger === -1);
    const soundingNotes = notes.filter((n) => n.finger >= 0);
    const isPalmMute = beat.notes.some((n) => n.isPalmMute) || !!fingering.hasPalmMute;
    const isAllDead = beat.notes.length > 0 && beat.notes.every((n) => n.isDead) && soundingNotes.length === 0;
    if (isAllDead) {
      const stringAdvices2 = Array.from({ length: stringCount }, (_, i) => ({
        stringIndex: i,
        stringNumber: i + 1,
        method: "brushing",
        badge: "ブラッシング",
        shortAdvice: "弦を浮かせたまま触れる",
        detailAdvice: "フレットを押さえ込まず、指を軽く弦全体に乗せてチャカチャカとリズムを刻みます。"
      }));
      return {
        hasMutedStrings: true,
        isPalmMute: false,
        isAllDead: true,
        stringAdvices: stringAdvices2,
        summary: "【左手ブラッシング】弦全体に指を軽く触れたままストローク（チャカ音）"
      };
    }
    const stringAdvices = [];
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
            method: "thumb",
            badge: "親指(T) / 薬指先",
            shortAdvice: "親指または薬指の先端で触れる",
            detailAdvice: `${strNum}弦は親指を上から回して触れるか、隣の弦を押さえる薬指の先を軽く当てて消音します。`
          });
        } else {
          stringAdvices.push({
            stringIndex: sIdx,
            stringNumber: strNum,
            method: "thumb",
            badge: "親指(T)",
            shortAdvice: "親指で上から触れる",
            detailAdvice: `親指をネックの上から軽く${strNum}弦に乗せて消音します。`
          });
        }
      } else if (sIdx === stringCount - 2 && sIdx > maxSounding) {
        stringAdvices.push({
          stringIndex: sIdx,
          stringNumber: strNum,
          method: "thumb",
          badge: "親指(T)",
          shortAdvice: "親指で触れるか弾かない",
          detailAdvice: `${strNum}弦は親指の先端で軽く触れるか、高音側の弦を狙ってピッキングします。`
        });
      } else if (sIdx === stringCount - 2 && maxSounding === stringCount - 1) {
        stringAdvices.push({
          stringIndex: sIdx,
          stringNumber: strNum,
          method: "pad",
          badge: "指の腹",
          shortAdvice: `${stringCount}弦を押さえる指の腹で触れる`,
          detailAdvice: `${stringCount}弦を押さえている指の腹を少し寝かせて${strNum}弦に触れ、消音します。`
        });
      } else if (sIdx > minSounding && sIdx < maxSounding) {
        stringAdvices.push({
          stringIndex: sIdx,
          stringNumber: strNum,
          method: "pad",
          badge: "指の腹",
          shortAdvice: "低音弦側の指の腹で触れる",
          detailAdvice: `低音側の弦を押さえている指の腹を寝かせて${strNum}弦に触れさせ、雑音をカットします。`
        });
      } else if (sIdx < minSounding) {
        if (indexFingerNote) {
          stringAdvices.push({
            stringIndex: sIdx,
            stringNumber: strNum,
            method: "pad",
            badge: "人差し指の腹",
            shortAdvice: "人差し指を寝かせて触れる",
            detailAdvice: `人差し指の腹を自然に寝かせて${strNum}弦に軽く触れておきます。`
          });
        } else {
          stringAdvices.push({
            stringIndex: sIdx,
            stringNumber: strNum,
            method: "pad",
            badge: "指の腹",
            shortAdvice: "空いている指の腹で触れる",
            detailAdvice: `${strNum}弦には指の腹を軽く添えて、不要な共鳴を防ぎます。`
          });
        }
      } else {
        stringAdvices.push({
          stringIndex: sIdx,
          stringNumber: strNum,
          method: "general",
          badge: "✕ 消音",
          shortAdvice: "近接する指で触れて消音",
          detailAdvice: `${strNum}弦は近くの指の側面や腹で軽く触れて消音してください。`
        });
      }
    }
    let summary = "";
    if (isPalmMute) {
      summary = "【P.M. 右手ミュート】右手のひらの付け根をブリッジ付近に乗せてピッキング";
    } else if (stringAdvices.length > 0) {
      const badges = stringAdvices.map((a) => `${a.stringNumber}弦(${a.badge})`).join("、");
      summary = `【ミュート】${badges} を消音して音の濁りを防ぎます`;
    } else {
      summary = "【全弦発音】ミュートなし。押さえた弦や開放弦をきれいに響かせましょう。";
    }
    return {
      hasMutedStrings: stringAdvices.length > 0,
      isPalmMute,
      isAllDead,
      stringAdvices,
      summary
    };
  }
  const FINGER_COLORS = {
    1: "#3b82f6",
    // 人差し指
    2: "#22c55e",
    // 中指
    3: "#f59e0b",
    // 薬指
    4: "#ef4444"
    // 小指
  };
  const FINGER_NAMES = {
    1: "人差し指",
    2: "中指",
    3: "薬指",
    4: "小指"
  };
  const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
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
  function escapeXml(str) {
    return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function renderFretboardSvg({
    current,
    next,
    showNext,
    tuning,
    muteInfo
  }) {
    const stringCount = tuning.length || 6;
    const frets = [...current?.notes ?? [], ...showNext ? next?.notes ?? [] : []].filter((n) => n.fret > 0).map((n) => n.fret);
    const minF = frets.length ? Math.min(...frets) : 1;
    const maxF = frets.length ? Math.max(...frets) : 5;
    const start = maxF <= 5 ? 1 : Math.max(1, minF - 1);
    const count = Math.max(5, maxF - start + 1);
    const boardWidth = count * FRET_W;
    const totalSvgWidth = FRET_START_X + boardWidth + 24;
    const boardH = (stringCount - 1) * STRING_GAP + 24;
    const totalSvgHeight = TOP + boardH + 34;
    const yOf = (s) => TOP + s * STRING_GAP;
    const xOf = (fret) => fret <= 0 ? HEAD_CENTER_X : FRET_START_X + (fret - start + 0.5) * FRET_W;
    const boardBottom = yOf(stringCount - 1);
    const renderNote = (n, kind) => {
      const y = yOf(n.stringIndex);
      const x = xOf(n.fret);
      const isNext = kind === "next";
      const cls = isNext ? "is-next" : "is-current";
      if (n.finger === -1) {
        const advice = kind === "current" ? muteInfo?.stringAdvices.find((a) => a.stringIndex === n.stringIndex) : null;
        const badgeText = advice ? advice.method === "thumb" ? "親指" : advice.method === "pad" ? "腹" : advice.method === "tip" ? "指先" : "" : "";
        const pill = !isNext && badgeText ? `<g class="mute-hint-pill">
              <rect x="${x - 14}" y="${y - DOT_R - 11}" width="28" height="12" rx="3" fill="#991b1b" stroke="#f87171" stroke-width="0.8"/>
              <text x="${x}" y="${y - DOT_R - 2.5}" text-anchor="middle" fill="#ffffff" font-size="9" font-weight="700" pointer-events="none">${escapeXml(badgeText)}</text>
            </g>` : "";
        return `<g class="${cls}">
        <title>${escapeXml(advice?.detailAdvice ?? "この弦は弾かない(消音)")}</title>
        <circle cx="${x}" cy="${y}" r="${isNext ? DOT_R + 1 : DOT_R}" fill="${isNext ? "none" : "#7f1d1d"}" stroke="#ef4444" stroke-width="${isNext ? 2 : 1.5}" ${isNext ? 'stroke-dasharray="3 3"' : ""}/>
        <text x="${x}" y="${y + 4.5}" text-anchor="middle" fill="${isNext ? "#ef4444" : "#ffffff"}" font-size="13" font-weight="800" pointer-events="none">✕</text>
        ${pill}
      </g>`;
      }
      if (n.finger === 0) {
        return `<g class="${cls}">
        <circle cx="${x}" cy="${y}" r="${isNext ? DOT_R + 1 : DOT_R}" fill="${isNext ? "none" : "#0f172a"}" stroke="#38bdf8" stroke-width="${isNext ? 2 : 2.5}" ${isNext ? 'stroke-dasharray="3 3"' : ""}/>
        <text x="${x}" y="${y + 4.5}" text-anchor="middle" fill="#38bdf8" font-size="12" font-weight="800" pointer-events="none">0</text>
      </g>`;
      }
      const color = FINGER_COLORS[n.finger] ?? "#3b82f6";
      const label = !isNext ? `<text x="${x}" y="${y + 4.5}" text-anchor="middle" class="finger-num">${n.finger}</text>` : `<text x="${x + DOT_R + 6}" y="${y - DOT_R + 2}" text-anchor="middle" class="finger-num-next" fill="${color}">${n.finger}</text>`;
      return `<g class="${cls}">
      <circle cx="${x}" cy="${y}" r="${isNext ? DOT_R + 2 : DOT_R}" fill="${isNext ? "none" : color}" stroke="${color}" stroke-width="${isNext ? 2 : 0}" ${isNext ? 'stroke-dasharray="4 3"' : ""} opacity="${n.sustained && !isNext ? 0.6 : 1}"/>
      ${label}
    </g>`;
    };
    const inlays = Array.from({ length: count }, (_, i) => start + i).map((f) => {
      if (f % 12 === 0) {
        return `<g>
          <circle cx="${xOf(f)}" cy="${yOf(1.5)}" r="4.5" fill="#e5ded0" opacity="0.6"/>
          <circle cx="${xOf(f)}" cy="${yOf(stringCount - 2.5)}" r="4.5" fill="#e5ded0" opacity="0.6"/>
        </g>`;
      }
      if (INLAYS.includes(f)) {
        return `<circle cx="${xOf(f)}" cy="${(TOP + boardBottom) / 2}" r="4.5" fill="#e5ded0" opacity="0.5"/>`;
      }
      return "";
    }).join("");
    const fretLines = Array.from({ length: count + 1 }, (_, i) => {
      const fx = FRET_START_X + i * FRET_W;
      return `<line x1="${fx}" x2="${fx}" y1="${TOP - 12}" y2="${TOP - 12 + boardH}" stroke="#a3a3a3" stroke-width="${i === 0 ? 3 : 2}"/>`;
    }).join("");
    const strings = Array.from({ length: stringCount }, (_, s) => {
      const y = yOf(s);
      const isMuted = !!current?.notes.some((n) => n.stringIndex === s && n.finger === -1) && !current?.notes.some((n) => n.stringIndex === s && n.finger >= 0);
      const thickness = 1.2 + s / Math.max(1, stringCount - 1) * 2.2;
      const stringColor = isMuted ? "#991b1b" : s < 3 ? "#e2e8f0" : "#cbd5e1";
      const noteLabel = NOTE_NAMES[(tuning[s] ?? 0) % 12];
      return `<g class="${isMuted ? "is-muted-string" : ""}">
      <line x1="${HEAD_X}" x2="${FRET_START_X + boardWidth}" y1="${y}" y2="${y}" stroke="${stringColor}" stroke-width="${thickness}" ${isMuted ? 'stroke-dasharray="6 4"' : ""} opacity="${isMuted ? 0.65 : 1}"/>
      <line x1="${HEAD_X}" x2="${FRET_START_X + boardWidth}" y1="${y + 1}" y2="${y + 1}" stroke="#000000" stroke-width="0.8" opacity="0.3"/>
      <text x="${HEAD_X - 12}" y="${y + 4}" text-anchor="end" class="string-label">${s + 1} <tspan fill="${isMuted ? "#f87171" : "#64748b"}">${noteLabel}</tspan></text>
    </g>`;
    }).join("");
    const fretLabels = Array.from({ length: count }, (_, i) => {
      const f = start + i;
      return `<text x="${xOf(f)}" y="${TOP + boardH + 16}" text-anchor="middle" class="fret-label">${f}</text>`;
    }).join("");
    const nextBarre = showNext && next?.barre ? `<rect x="${xOf(next.barre.fret) - DOT_R - 2}" y="${yOf(next.barre.fromString) - DOT_R - 2}" width="${(DOT_R + 2) * 2}" height="${yOf(next.barre.toString) - yOf(next.barre.fromString) + (DOT_R + 2) * 2}" rx="${DOT_R + 2}" fill="none" stroke="${FINGER_COLORS[1]}" stroke-width="2" stroke-dasharray="4 3"/>` : "";
    const curBarre = current?.barre ? `<rect x="${xOf(current.barre.fret) - DOT_R}" y="${yOf(current.barre.fromString) - DOT_R}" width="${DOT_R * 2}" height="${yOf(current.barre.toString) - yOf(current.barre.fromString) + DOT_R * 2}" rx="${DOT_R}" fill="${FINGER_COLORS[1]}" opacity="0.88"/>` : "";
    const nextNotes = showNext && next ? next.notes.map((n) => renderNote(n, "next")).join("") : "";
    const curNotes = current ? current.notes.map((n) => renderNote(n, "current")).join("") : "";
    const pmBadge = muteInfo?.isPalmMute ? `<g transform="translate(${Math.max(FRET_START_X + 20, FRET_START_X + boardWidth - 120)}, 4)">
        <rect x="0" y="0" width="120" height="18" rx="9" fill="#78350f" stroke="#f59e0b" stroke-width="1.2"/>
        <text x="60" y="13" text-anchor="middle" fill="#fef3c7" font-size="10" font-weight="800" pointer-events="none">🖐️ P.M. 右手ミュート</text>
      </g>` : "";
    const deadBadge = muteInfo?.isAllDead ? `<g transform="translate(${Math.max(FRET_START_X + 20, FRET_START_X + boardWidth - 130)}, 4)">
        <rect x="0" y="0" width="130" height="18" rx="9" fill="#7f1d1d" stroke="#ef4444" stroke-width="1.2"/>
        <text x="65" y="13" text-anchor="middle" fill="#ffffff" font-size="10" font-weight="800" pointer-events="none">⚡ ブラッシング (全弦)</text>
      </g>` : "";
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
  const TUNING_PRESETS = {
    std: { label: "Standard (E)", tuning: STANDARD_GUITAR_TUNING },
    dropd: { label: "Drop D", tuning: DROP_D_TUNING },
    eb: { label: "Half-Step (Eb)", tuning: HALF_STEP_DOWN_TUNING },
    bass: { label: "Bass (4弦)", tuning: STANDARD_BASS_TUNING }
  };
  const DEMO_BEATS = [
    {
      label: "C (6弦親指ミュート)",
      beat: {
        chordLabel: "C",
        notes: [
          { stringIndex: 0, fret: 0 },
          { stringIndex: 1, fret: 1 },
          { stringIndex: 2, fret: 0 },
          { stringIndex: 3, fret: 2 },
          { stringIndex: 4, fret: 3 }
        ]
      }
    },
    {
      label: "F (1F セーハ)",
      beat: {
        chordLabel: "F",
        notes: [
          { stringIndex: 0, fret: 1 },
          { stringIndex: 1, fret: 1 },
          { stringIndex: 2, fret: 2 },
          { stringIndex: 3, fret: 3 },
          { stringIndex: 4, fret: 3 },
          { stringIndex: 5, fret: 1 }
        ]
      }
    },
    {
      label: "E5 パワーコード (P.M.)",
      beat: {
        chordLabel: "E5",
        notes: [
          { stringIndex: 4, fret: 2, isPalmMute: true },
          { stringIndex: 5, fret: 0, isPalmMute: true }
        ]
      }
    },
    {
      label: "全弦ブラッシング",
      beat: {
        notes: [
          { stringIndex: 0, fret: 0, isDead: true },
          { stringIndex: 1, fret: 0, isDead: true },
          { stringIndex: 2, fret: 0, isDead: true },
          { stringIndex: 3, fret: 0, isDead: true },
          { stringIndex: 4, fret: 0, isDead: true },
          { stringIndex: 5, fret: 0, isDead: true }
        ]
      }
    }
  ];
  const OVERLAY_CSS = `
:host {
  all: initial;
  font-family: -apple-system, BlinkMacSystemFont, 'Hiragino Sans', 'Yu Gothic UI', system-ui, sans-serif;
  color: #e6e8ee;
}
* { box-sizing: border-box; }

.dock {
  position: fixed;
  z-index: 2147483640;
  background: rgba(24, 27, 34, 0.96);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.55);
  color: #e6e8ee;
  transition: background 0.15s ease;
}
.dock.pos-top {
  top: 0;
  left: 0;
  right: 0;
  border-bottom: 1px solid #353c4c;
  padding-top: env(safe-area-inset-top, 0px);
}
.dock.pos-bottom {
  bottom: 0;
  left: 0;
  right: 310px;
  border-top: 1px solid #353c4c;
  border-right: 1px solid #353c4c;
  border-top-right-radius: 12px;
  padding-bottom: env(safe-area-inset-bottom, 0px);
}
.dock.pos-float {
  width: min(860px, calc(100vw - 24px));
  border: 1px solid #454e63;
  border-radius: 12px;
  overflow: hidden;
}
.dock.pos-float .bar {
  cursor: grab;
  user-select: none;
  -webkit-user-select: none;
  touch-action: none;
}
.dock.pos-float .bar:active {
  cursor: grabbing;
}
.dock.translucent {
  background: rgba(18, 21, 28, 0.72);
}

.chips-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 5px 14px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
  background: rgba(0, 0, 0, 0.22);
  font-size: 12px;
}
.chips-label {
  font-size: 11px;
  font-weight: 700;
  color: #9aa1b1;
  margin-right: 2px;
}
.fchip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  background: rgba(255, 255, 255, 0.07);
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 999px;
  padding: 2px 9px 2px 4px;
  color: #f1f5f9;
  font-weight: 600;
}
.fchip i {
  display: inline-grid;
  place-items: center;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  font-style: normal;
  font-size: 10px;
  font-weight: 800;
  color: #fff;
}
.fchip.open i {
  background: #0f172a;
  border: 1.5px solid #38bdf8;
  color: #38bdf8;
}
.fchip.mute {
  border-color: rgba(239, 68, 68, 0.45);
  background: rgba(127, 29, 29, 0.35);
}
.fchip.mute i {
  background: #991b1b;
  color: #fff;
}

.bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 7px 12px;
  border-bottom: 1px solid #2c313f;
  background: rgba(18, 20, 26, 0.85);
}

.brand {
  font-weight: 800;
  font-size: 13px;
  color: #f5c518;
  display: flex;
  align-items: center;
  gap: 6px;
}

.status-pill {
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 999px;
  background: #262b36;
  color: #9aa1b1;
  border: 1px solid #394052;
}
.status-pill.tracking {
  background: rgba(34, 197, 94, 0.16);
  color: #86efac;
  border-color: rgba(34, 197, 94, 0.45);
}
.status-pill.demo {
  background: rgba(245, 197, 24, 0.16);
  color: #fde68a;
  border-color: rgba(245, 197, 24, 0.45);
}

.controls {
  margin-left: auto;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

button, select {
  font-family: inherit;
  font-size: 12px;
  background: #272c38;
  color: #e6e8ee;
  border: 1px solid #3d4456;
  border-radius: 7px;
  padding: 5px 10px;
  cursor: pointer;
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;
}
button:hover, select:hover { border-color: #7c8599; }
button.on {
  background: #f5c518;
  color: #111;
  border-color: #f5c518;
  font-weight: 700;
}

.body {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 14px 10px;
}
.dock.compact .body {
  padding: 4px 10px 6px;
}

.info {
  width: 190px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.chord-row {
  display: flex;
  align-items: baseline;
  gap: 8px;
}
.tag {
  font-size: 10px;
  color: #9aa1b1;
  border: 1px solid #3a4050;
  border-radius: 4px;
  padding: 0 5px;
}
.chord-now {
  font-size: 28px;
  font-weight: 800;
  color: #f5c518;
  line-height: 1.1;
}
.chord-next {
  font-size: 16px;
  font-weight: 700;
  color: #cbd5e1;
}
.pos {
  font-size: 12px;
  color: #9aa1b1;
}
.pos b {
  color: #fff;
  font-size: 14px;
}
.barre-tag {
  margin-left: 6px;
  background: #3b82f6;
  color: #fff;
  border-radius: 4px;
  padding: 1px 5px;
  font-size: 11px;
  font-weight: 700;
}
.legend {
  display: flex;
  flex-wrap: wrap;
  gap: 3px 8px;
  font-size: 11px;
  color: #9aa1b1;
}
.legend-item {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}
.legend-item i {
  display: inline-grid;
  place-items: center;
  width: 15px;
  height: 15px;
  border-radius: 50%;
  font-style: normal;
  font-size: 9px;
  font-weight: 800;
  color: #fff;
  opacity: 0.45;
}
.legend-item.active { color: #fff; }
.legend-item.active i { opacity: 1; }

.board {
  flex: 1;
  min-width: 0;
  display: flex;
  justify-content: center;
}
.fretboard {
  width: 100%;
  max-width: 680px;
  max-height: 195px;
}
.dock.compact .fretboard {
  max-height: 138px;
}
.fretboard .string-label { fill: #e6e8ee; font-size: 11px; font-weight: 600; font-family: monospace; }
.fretboard .fret-label { fill: #9aa1b1; font-size: 12px; font-weight: 500; }
.fretboard .fret-label-zero { fill: #38bdf8; font-size: 12px; font-weight: 700; }
.fretboard .finger-num { fill: #fff; font-size: 14px; font-weight: 800; pointer-events: none; }
.fretboard .finger-num-next { font-size: 11px; font-weight: 700; opacity: 0.85; pointer-events: none; }
.fretboard .is-next { opacity: 0.8; }

.mute-card {
  width: 240px;
  flex-shrink: 0;
  background: #232733;
  border: 1px solid #353b4d;
  border-radius: 8px;
  padding: 7px 9px;
  display: flex;
  flex-direction: column;
  gap: 5px;
  font-size: 11.5px;
}
.mute-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-bottom: 1px solid #343a4c;
  padding-bottom: 4px;
  font-weight: 700;
  color: #f87171;
}
.badge-pm {
  background: #78350f;
  color: #fde68a;
  border: 1px solid #d97706;
  font-size: 10px;
  padding: 1px 5px;
  border-radius: 4px;
}
.badge-brush {
  background: #7f1d1d;
  color: #fecaca;
  border: 1px solid #ef4444;
  font-size: 10px;
  padding: 1px 5px;
  border-radius: 4px;
}
.mute-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 92px;
  overflow-y: auto;
}
.mute-item {
  display: flex;
  align-items: center;
  gap: 5px;
  background: rgba(0, 0, 0, 0.25);
  padding: 3px 6px;
  border-radius: 4px;
}
.mute-str {
  font-weight: 800;
  color: #f87171;
  font-family: monospace;
}
.mute-tag {
  background: #991b1b;
  color: #fff;
  font-size: 10px;
  font-weight: 700;
  padding: 1px 4px;
  border-radius: 3px;
  white-space: nowrap;
}
.mute-txt {
  color: #cbd5e1;
  font-size: 11px;
  line-height: 1.3;
}
.mute-ok {
  color: #86efac;
  font-size: 11px;
  line-height: 1.4;
}
.mute-summary {
  font-size: 10.5px;
  color: #9aa1b1;
  border-top: 1px dashed #3a4154;
  padding-top: 4px;
  line-height: 1.35;
}

.diag-panel {
  padding: 8px 14px;
  border-top: 1px solid #2f3545;
  background: #14171f;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
  color: #cbd5e1;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 16px;
}

.fab {
  position: fixed;
  right: 16px;
  top: calc(12px + env(safe-area-inset-top, 0px));
  z-index: 2147483640;
  background: #f5c518;
  color: #111;
  border: none;
  border-radius: 999px;
  padding: 9px 15px;
  font-weight: 800;
  font-size: 13px;
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.45);
  cursor: pointer;
}

/* iPad 縦向き / 狭幅対応 */
@media (max-width: 960px) {
  .dock.pos-bottom {
    right: 0;
    border-right: none;
    border-top-right-radius: 0;
  }
}
@media (max-width: 820px) {
  .body {
    flex-wrap: wrap;
    gap: 8px;
  }
  .info {
    width: auto;
    flex-direction: row;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px 12px;
  }
  .chord-now { font-size: 22px; }
  .mute-card {
    width: 100%;
  }
}
`;
  function esc(str) {
    return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  class OverlayUI {
    constructor(initial, onSettingsChange) {
      this.onSettingsChange = onSettingsChange;
      this.settings = { ...initial };
      this.host = document.createElement("div");
      this.host.id = "sfg-overlay-host";
      this.shadow = this.host.attachShadow({ mode: "open" });
      const style = document.createElement("style");
      style.textContent = OVERLAY_CSS;
      this.shadow.appendChild(style);
      this.rootEl = document.createElement("div");
      this.shadow.appendChild(this.rootEl);
      this.rootEl.addEventListener("click", (e) => this.handleClick(e));
      this.rootEl.addEventListener("change", (e) => this.handleChange(e));
      this.rootEl.addEventListener("pointerdown", (e) => this.handlePointerDown(e));
      window.addEventListener("pointermove", (e) => this.handlePointerMove(e));
      window.addEventListener("pointerup", () => this.handlePointerUp());
      document.documentElement.appendChild(this.host);
    }
    onSettingsChange;
    host;
    shadow;
    rootEl;
    settings;
    lastRenderKey = "";
    lastSnapshot = null;
    dragState = null;
    getSettings() {
      return this.settings;
    }
    getPreferredTuning() {
      return TUNING_PRESETS[this.settings.tuningKey].tuning;
    }
    update(snapshot, force = false) {
      this.lastSnapshot = snapshot;
      const tuning = this.getPreferredTuning();
      const isDemo = this.settings.demoIndex >= 0;
      let current = snapshot.current;
      let next = snapshot.next;
      let currentChord = snapshot.currentChord;
      let nextChord = snapshot.nextChord;
      let muteInfo = snapshot.muteInfo;
      let effectiveTuning = tuning.length === snapshot.stringCount ? tuning : tuning.slice(0, snapshot.stringCount);
      if (effectiveTuning.length < snapshot.stringCount) effectiveTuning = STANDARD_GUITAR_TUNING;
      if (isDemo) {
        const demo = DEMO_BEATS[this.settings.demoIndex % DEMO_BEATS.length];
        const nextDemo = DEMO_BEATS[(this.settings.demoIndex + 1) % DEMO_BEATS.length];
        effectiveTuning = STANDARD_GUITAR_TUNING;
        current = fingerSimpleBeat(demo.beat, 1, 6);
        next = fingerSimpleBeat(nextDemo.beat, 1, 6);
        currentChord = guessChordName(demo.beat, effectiveTuning);
        nextChord = guessChordName(nextDemo.beat, effectiveTuning);
        muteInfo = analyzeSimpleMuteGuide(current, demo.beat, effectiveTuning);
      }
      const renderKey = JSON.stringify({
        s: this.settings,
        st: snapshot.status,
        c: current,
        n: this.settings.showNext ? next : null,
        cc: currentChord,
        nc: nextChord,
        d: this.settings.showDiagnostics ? snapshot.diagnostics : null
      });
      if (!force && renderKey === this.lastRenderKey) return;
      this.lastRenderKey = renderKey;
      if (this.settings.minimized) {
        this.rootEl.innerHTML = `<button class="fab" data-action="toggle-min">🎸 Finger Guide を開く</button>`;
        return;
      }
      const statusBadge = isDemo ? `<span class="status-pill demo">🧪 テスト表示: ${esc(DEMO_BEATS[this.settings.demoIndex % DEMO_BEATS.length].label)}</span>` : snapshot.status === "tracking" ? `<span class="status-pill tracking">🟢 連動中 (${snapshot.diagnostics.beatCount}拍)</span>` : snapshot.status === "waiting-cursor" ? `<span class="status-pill">🟡 再生すると自動連動</span>` : `<span class="status-pill">⚪ タブ譜を検出待ち</span>`;
      const usedFingers = new Set((current?.notes ?? []).map((n) => n.finger).filter((f) => f > 0));
      const legendHtml = [1, 2, 3, 4].map(
        (f) => `<span class="legend-item ${usedFingers.has(f) ? "active" : ""}"><i style="background:${FINGER_COLORS[f]}">${f}</i>${FINGER_NAMES[f]}</span>`
      ).join("") + `<span class="legend-item"><i style="background:#0f172a;border:1.5px solid #38bdf8;color:#38bdf8">0</i>開放</span><span class="legend-item"><i style="background:#7f1d1d;border:1.5px solid #ef4444;color:#fff">✕</i>ミュート</span>`;
      const fretboardHtml = renderFretboardSvg({
        current,
        next,
        showNext: this.settings.showNext,
        tuning: effectiveTuning,
        muteInfo
      });
      const muteListHtml = muteInfo.stringAdvices.length > 0 ? `<ul class="mute-list">${muteInfo.stringAdvices.map(
        (a) => `<li class="mute-item"><span class="mute-str">${a.stringNumber}弦</span><span class="mute-tag">${esc(a.badge)}</span><span class="mute-txt">${esc(a.shortAdvice)}</span></li>`
      ).join("")}</ul>` : muteInfo.isPalmMute ? `<div class="mute-txt">右手の手のひら端をブリッジ付近に軽く当ててピッキングします。</div>` : `<div class="mute-ok">🟢 発音弦のみ。不要な共鳴がないよう鳴らしましょう。</div>`;
      const muteCardHtml = this.settings.showMuteGuide ? `<div class="mute-card">
          <div class="mute-head">
            <span>🔇 ミュート指示</span>
            ${muteInfo.isPalmMute ? '<span class="badge-pm">右手 P.M.</span>' : ""}
            ${muteInfo.isAllDead ? '<span class="badge-brush">ブラッシング</span>' : ""}
          </div>
          ${muteListHtml}
          <div class="mute-summary">${esc(muteInfo.summary)}</div>
        </div>` : "";
      const diag = snapshot.diagnostics;
      const diagHtml = this.settings.showDiagnostics ? `<div class="diag-panel">
          <span>SVG:${diag.svgCount}</span>
          <span>Cursor:${diag.cursorFound ? `${diag.cursorStrategy} (x=${diag.cursorRect?.x}, h=${diag.cursorRect?.height})` : "未検出"}</span>
          <span>Rows:${diag.rowCount}</span>
          <span>Strings:${diag.stringCount}</span>
          <span>Beats:${diag.beatCount} (idx=${diag.currentBeatIndex})</span>
          <button data-action="copy-diag">📋 診断をコピー</button>
          <button data-action="cycle-demo">${isDemo ? "▶ 実画面連動へ戻す" : "🧪 テストコード確認"}</button>
          ${isDemo ? '<button data-action="next-demo">次のテスト ⏭</button>' : ""}
        </div>` : "";
      const tuningOptions = Object.keys(TUNING_PRESETS).map(
        (k) => `<option value="${k}" ${this.settings.tuningKey === k ? "selected" : ""}>${esc(TUNING_PRESETS[k].label)}</option>`
      ).join("");
      const chips = [];
      if (muteInfo.isAllDead) {
        chips.push(`<span class="fchip mute"><i>✕</i>全弦ブラッシング（軽く触れてストローク）</span>`);
      } else if (current) {
        if (current.barre) {
          const b = current.barre;
          chips.push(
            `<span class="fchip"><i style="background:${FINGER_COLORS[1]}">1</i>${b.fromString + 1}〜${b.toString + 1}弦 ${b.fret}F セーハ</span>`
          );
        }
        const fretted = [...current.notes].filter((n) => n.finger > 0 && !(current.barre && n.finger === 1 && n.fret === current.barre.fret)).sort((a, b) => a.finger - b.finger || a.stringIndex - b.stringIndex);
        for (const n of fretted) {
          chips.push(
            `<span class="fchip"><i style="background:${FINGER_COLORS[n.finger]}">${n.finger}</i>${n.stringIndex + 1}弦 ${n.fret}F</span>`
          );
        }
        const opens = current.notes.filter((n) => n.finger === 0).map((n) => n.stringIndex + 1).sort((a, b) => a - b);
        if (opens.length > 0) {
          chips.push(`<span class="fchip open"><i>0</i>${opens.join("・")}弦 開放</span>`);
        }
        if (muteInfo.stringAdvices.length > 0) {
          const mText = muteInfo.stringAdvices.map((a) => `${a.stringNumber}弦(${a.badge})`).join(" / ");
          chips.push(`<span class="fchip mute"><i>✕</i>${esc(mText)}</span>`);
        }
      }
      const chipsBarHtml = chips.length > 0 ? `<div class="chips-bar"><span class="chips-label">押さえ方:</span>${chips.join("")}</div>` : "";
      const posLabel = this.settings.dockPosition === "top" ? "⬆ 上固定" : this.settings.dockPosition === "bottom" ? "⬇ 下(左寄)" : "✋ 自由移動";
      const floatStyle = this.settings.dockPosition === "float" ? `style="left:${Math.max(8, Math.min(window.innerWidth - 180, this.settings.floatX))}px;top:${Math.max(8, Math.min(window.innerHeight - 100, this.settings.floatY))}px"` : "";
      this.rootEl.innerHTML = `
      <div class="dock pos-${this.settings.dockPosition} ${this.settings.compact ? "compact" : ""} ${this.settings.translucent ? "translucent" : ""}" ${floatStyle}>
        <div class="bar">
          <span class="brand">${this.settings.dockPosition === "float" ? "✥ " : ""}🎸 Finger Guide</span>
          ${statusBadge}
          <div class="controls">
            <select data-action="tuning" aria-label="チューニング">${tuningOptions}</select>
            <button data-action="cycle-pos" title="配置切替 (上固定 / 下左寄せ / ドラッグ自由移動)">${posLabel}</button>
            <button class="${this.settings.showNext ? "on" : ""}" data-action="toggle-next">次の指</button>
            <button class="${this.settings.showMuteGuide ? "on" : ""}" data-action="toggle-mute">🔇 ミュート</button>
            <button class="${this.settings.translucent ? "on" : ""}" data-action="toggle-trans">半透明</button>
            <button class="${this.settings.compact ? "on" : ""}" data-action="toggle-compact">${this.settings.compact ? "標準サイズ" : "コンパクト"}</button>
            <button class="${this.settings.showDiagnostics ? "on" : ""}" data-action="toggle-diag">🔧 診断</button>
            <button data-action="toggle-min">▲ 隠す</button>
          </div>
        </div>
        ${chipsBarHtml}
        <div class="body">
          <div class="info">
            <div class="chord-row">
              <span class="tag">今</span>
              <span class="chord-now">${esc(currentChord ?? (muteInfo.isAllDead ? "✕" : current?.notes.length ? "単音" : "—"))}</span>
            </div>
            ${this.settings.showNext ? `<div class="chord-row"><span class="tag">次</span><span class="chord-next">${esc(nextChord ?? (next?.isAllDead ? "✕" : next?.notes.length ? "単音" : "—"))}</span></div>` : ""}
            <div class="pos">
              ポジション: <b>${current?.position ?? 1}</b>F
              ${current?.barre ? `<span class="barre-tag">セーハ ${current.barre.fret}F</span>` : ""}
            </div>
            <div class="legend">${legendHtml}</div>
          </div>
          <div class="board">${fretboardHtml}</div>
          ${muteCardHtml}
        </div>
        ${diagHtml}
      </div>
    `;
    }
    handleClick(e) {
      const target = e.target?.closest("[data-action]");
      if (!target) return;
      const action = target.dataset.action;
      if (action === "toggle-min") {
        this.settings = { ...this.settings, minimized: !this.settings.minimized };
      } else if (action === "toggle-next") {
        this.settings = { ...this.settings, showNext: !this.settings.showNext };
      } else if (action === "toggle-mute") {
        this.settings = { ...this.settings, showMuteGuide: !this.settings.showMuteGuide };
      } else if (action === "toggle-compact") {
        this.settings = { ...this.settings, compact: !this.settings.compact };
      } else if (action === "toggle-trans") {
        this.settings = { ...this.settings, translucent: !this.settings.translucent };
      } else if (action === "cycle-pos") {
        const order = ["top", "float", "bottom"];
        const nextPos = order[(order.indexOf(this.settings.dockPosition) + 1) % order.length];
        this.settings = { ...this.settings, dockPosition: nextPos };
      } else if (action === "toggle-diag") {
        this.settings = { ...this.settings, showDiagnostics: !this.settings.showDiagnostics };
      } else if (action === "cycle-demo") {
        this.settings = { ...this.settings, demoIndex: this.settings.demoIndex >= 0 ? -1 : 0 };
      } else if (action === "next-demo") {
        this.settings = { ...this.settings, demoIndex: (this.settings.demoIndex + 1) % DEMO_BEATS.length };
      } else if (action === "copy-diag" && this.lastSnapshot) {
        const payload = JSON.stringify(
          { url: location.href, ua: navigator.userAgent, diag: this.lastSnapshot.diagnostics },
          null,
          2
        );
        navigator.clipboard?.writeText(payload).catch(() => {
        });
        target.textContent = "✅ コピー済み";
        setTimeout(() => {
          if (this.lastSnapshot) this.update(this.lastSnapshot, true);
        }, 1200);
        return;
      } else {
        return;
      }
      this.onSettingsChange(this.settings);
      if (this.lastSnapshot) this.update(this.lastSnapshot, true);
    }
    handleChange(e) {
      const target = e.target;
      if (!target || target.dataset.action !== "tuning") return;
      this.settings = {
        ...this.settings,
        tuningKey: target.value
      };
      this.onSettingsChange(this.settings);
      if (this.lastSnapshot) this.update(this.lastSnapshot, true);
    }
    handlePointerDown(e) {
      if (this.settings.dockPosition !== "float") return;
      const target = e.target;
      if (!target || target.closest("button, select, input, a")) return;
      if (!target.closest(".bar")) return;
      this.dragState = {
        startX: e.clientX,
        startY: e.clientY,
        origX: this.settings.floatX,
        origY: this.settings.floatY
      };
    }
    handlePointerMove(e) {
      if (!this.dragState) return;
      const dx = e.clientX - this.dragState.startX;
      const dy = e.clientY - this.dragState.startY;
      const nextX = Math.max(8, Math.min(window.innerWidth - 180, Math.round(this.dragState.origX + dx)));
      const nextY = Math.max(8, Math.min(window.innerHeight - 100, Math.round(this.dragState.origY + dy)));
      this.settings = { ...this.settings, floatX: nextX, floatY: nextY };
      const dock = this.rootEl.querySelector(".dock");
      if (dock) {
        dock.style.left = `${nextX}px`;
        dock.style.top = `${nextY}px`;
      }
    }
    handlePointerUp() {
      if (!this.dragState) return;
      this.dragState = null;
      this.onSettingsChange(this.settings);
    }
    destroy() {
      this.host.remove();
    }
  }
  const SONGSTERR_KNOWN_GLYPHS = [
    {
      char: "0",
      holes: 1,
      d: "M 6.51 5.06 c 0 1.8 -0.2 5.17 -3.25 5.17 S 0 6.86 0 5.06 C 0.01 3.26 0.27 0 3.26 0 C 6.25 0 6.51 3.26 6.51 5.06 Z M 3.26 8.64 C 4.49 8.64 4.5 6.76 4.5 5.06 c 0 -1.5 0 -3.47 -1.24 -3.47 S 2.01 3.56 2.01 5.06 c 0 1.7 0.01 3.58 1.25 3.58 Z"
    },
    {
      char: "2",
      holes: 0,
      d: "M 0.21 2.95 c 0.2 -2.28 1.77 -2.95 3.4 -2.95 c 2 0 3.13 1.2 3.12 2.95 C 6.71 5.42 3.48 7.05 2.92 8.27 h 3.8 v 1.78 h -6.72 C 0.21 6.83 4.48 5.18 4.78 3.14 c 0.1 -0.8 -0.29 -1.5 -1.16 -1.56 c -1.2 -0.08 -1.47 0.86 -1.5 1.57 l -1.92 -0.2 Z"
    },
    {
      char: "3",
      holes: 0,
      d: "M 6.64 7.4 A 3.28 3.28 0 0 1 3.32 10.23 c -2.03 0 -3.2 -1.31 -3.32 -2.83 l 1.86 -0.22 c 0.04 0.62 0.48 1.5 1.48 1.46 c 0.76 -0.04 1.26 -0.65 1.33 -1.47 C 4.73 6.43 4.43 4.93 2.47 5.54 l 0.2 -1.57 C 3.57 4.03 4.15 3.59 4.26 2.91 c 0.1 -0.73 -0.27 -1.31 -1.08 -1.33 c -0.81 -0.02 -1.23 0.71 -1.27 1.34 l -1.77 -0.3 c 0.3 -1.75 1.3 -2.5 2.97 -2.62 c 1.57 -0.1 3.09 1 3.09 2.62 c 0 0.82 -0.54 1.58 -1.43 2.06 c 0.5 0.08 2.06 0.7 1.87 2.72 Z"
    }
  ];
  const CANVAS_W = 24;
  const CANVAS_H = 28;
  const INNER_W = 18;
  const INNER_H = 22;
  let cachedCanvas = null;
  let cachedCtx = null;
  let templates = null;
  function getCtx() {
    if (cachedCtx) return cachedCtx;
    cachedCanvas = document.createElement("canvas");
    cachedCanvas.width = CANVAS_W;
    cachedCanvas.height = CANVAS_H;
    cachedCtx = cachedCanvas.getContext("2d", { willReadFrequently: true });
    return cachedCtx;
  }
  function dilateBits(bits) {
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
  function rasterizePathToBits(d, bbox) {
    const ctx = getCtx();
    if (!ctx || bbox.w <= 0 || bbox.h <= 0) return null;
    const tmpW = 48;
    const tmpH = 48;
    const tmpCanvas = document.createElement("canvas");
    tmpCanvas.width = tmpW;
    tmpCanvas.height = tmpH;
    const tctx = tmpCanvas.getContext("2d", { willReadFrequently: true });
    if (!tctx) return null;
    const preScale = Math.min(34 / Math.max(bbox.w, 1), 34 / Math.max(bbox.h, 1));
    tctx.clearRect(0, 0, tmpW, tmpH);
    tctx.save();
    tctx.translate(tmpW / 2 - (bbox.minX + bbox.w / 2) * preScale, tmpH / 2 - (bbox.minY + bbox.h / 2) * preScale);
    tctx.scale(preScale, preScale);
    tctx.fillStyle = "#000";
    try {
      tctx.fill(new Path2D(d), "evenodd");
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
  function rasterizeFontCharToBits(ch, font) {
    const ctx = getCtx();
    if (!ctx) return null;
    const tmpW = 48;
    const tmpH = 48;
    const tmpCanvas = document.createElement("canvas");
    tmpCanvas.width = tmpW;
    tmpCanvas.height = tmpH;
    const tctx = tmpCanvas.getContext("2d", { willReadFrequently: true });
    if (!tctx) return null;
    tctx.clearRect(0, 0, tmpW, tmpH);
    tctx.fillStyle = "#000";
    tctx.font = font;
    tctx.textAlign = "center";
    tctx.textBaseline = "middle";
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
  function getTemplates() {
    if (templates) return templates;
    const out = [];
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
          bonus: 0.04
        });
      }
    }
    const expectedHoles = {
      "0": 1,
      "1": 0,
      "2": 0,
      "3": 0,
      "4": 1,
      "5": 0,
      "6": 1,
      "7": 0,
      "8": 2,
      "9": 1,
      X: 0
    };
    const fonts = [
      "700 28px Arial, Helvetica, sans-serif",
      '700 28px "Segoe UI", -apple-system, BlinkMacSystemFont, sans-serif',
      "800 28px sans-serif"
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
          bonus: 0
        });
      }
    }
    templates = out;
    return out;
  }
  function splitSubpaths(d) {
    const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+)(?:[eE][-+]?\d+)?/g);
    if (!tokens) return [];
    const results = [];
    let i = 0;
    let cmd = "";
    let cx = 0;
    let cy = 0;
    let startX = 0;
    let startY = 0;
    let curParts = [];
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const includePt = (x, y) => {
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
          d: curParts.join(" "),
          minX,
          minY,
          maxX,
          maxY,
          w,
          h,
          cx: (minX + maxX) / 2,
          cy: (minY + maxY) / 2,
          area: w * h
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
        case "M": {
          flush();
          cx = num();
          cy = num();
          startX = cx;
          startY = cy;
          includePt(cx, cy);
          curParts.push(`M ${cx} ${cy}`);
          cmd = "L";
          break;
        }
        case "m": {
          flush();
          cx += num();
          cy += num();
          startX = cx;
          startY = cy;
          includePt(cx, cy);
          curParts.push(`M ${cx} ${cy}`);
          cmd = "l";
          break;
        }
        case "L": {
          cx = num();
          cy = num();
          includePt(cx, cy);
          curParts.push(`L ${cx} ${cy}`);
          break;
        }
        case "l": {
          const dx = num();
          const dy = num();
          cx += dx;
          cy += dy;
          includePt(cx, cy);
          curParts.push(`l ${dx} ${dy}`);
          break;
        }
        case "H": {
          cx = num();
          includePt(cx, cy);
          curParts.push(`H ${cx}`);
          break;
        }
        case "h": {
          const dx = num();
          cx += dx;
          includePt(cx, cy);
          curParts.push(`h ${dx}`);
          break;
        }
        case "V": {
          cy = num();
          includePt(cx, cy);
          curParts.push(`V ${cy}`);
          break;
        }
        case "v": {
          const dy = num();
          cy += dy;
          includePt(cx, cy);
          curParts.push(`v ${dy}`);
          break;
        }
        case "C": {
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
        case "c": {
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
        case "S": {
          const x2 = num();
          const y2 = num();
          cx = num();
          cy = num();
          includePt(x2, y2);
          includePt(cx, cy);
          curParts.push(`S ${x2} ${y2} ${cx} ${cy}`);
          break;
        }
        case "s": {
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
        case "Q": {
          const x1 = num();
          const y1 = num();
          cx = num();
          cy = num();
          includePt(x1, y1);
          includePt(cx, cy);
          curParts.push(`Q ${x1} ${y1} ${cx} ${cy}`);
          break;
        }
        case "q": {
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
        case "T": {
          cx = num();
          cy = num();
          includePt(cx, cy);
          curParts.push(`T ${cx} ${cy}`);
          break;
        }
        case "t": {
          const dx = num();
          const dy = num();
          cx += dx;
          cy += dy;
          includePt(cx, cy);
          curParts.push(`t ${dx} ${dy}`);
          break;
        }
        case "A": {
          const rx = num();
          const ry = num();
          const rot = num();
          const large = num();
          const sweep = num();
          const nx = num();
          const ny = num();
          includePt((cx + nx) / 2, (cy + ny) / 2);
          cx = nx;
          cy = ny;
          includePt(cx, cy);
          curParts.push(`A ${rx} ${ry} ${rot} ${large} ${sweep} ${nx} ${ny}`);
          break;
        }
        case "a": {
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
        case "Z":
        case "z": {
          cx = startX;
          cy = startY;
          curParts.push("Z");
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
  function groupGlyphSubpaths(subpaths) {
    const valid = subpaths.filter((s) => s.h >= 2.2 && s.h <= 24 && s.w >= 1.2 && s.w <= 18);
    valid.sort((a, b) => b.area - a.area);
    const groups = [];
    for (const sub of valid) {
      let parent = null;
      for (const g of groups) {
        const o = g.outer;
        if (sub.cx >= o.minX - 0.5 && sub.cx <= o.maxX + 0.5 && sub.cy >= o.minY - 0.5 && sub.cy <= o.maxY + 0.5 && sub.area < o.area * 0.72) {
          parent = g;
          break;
        }
      }
      if (parent) {
        parent.holes.push(sub);
        parent.subpaths.push(sub);
        parent.combinedD += " " + sub.d;
      } else {
        if (sub.h < 5.5) continue;
        groups.push({
          outer: sub,
          holes: [],
          subpaths: [sub],
          combinedD: sub.d
        });
      }
    }
    return groups;
  }
  function classifyGlyph(group) {
    const o = group.outer;
    const rast = rasterizePathToBits(group.combinedD, o);
    if (!rast) return null;
    const tpls = getTemplates();
    const holeCount = group.holes.length;
    const firstHole = group.holes[0];
    const holeRelY = firstHole ? (firstHole.cy - o.minY) / Math.max(1, o.h) : -1;
    const holeHeightRatio = firstHole ? firstHole.h / Math.max(1, o.h) : 0;
    let bestChar = "";
    let bestScore = -1;
    for (const tpl of tpls) {
      let hitA = 0;
      let hitB = 0;
      const len = rast.bits.length;
      for (let k = 0; k < len; k++) {
        if (rast.bits[k] && tpl.dilated[k]) hitA++;
        if (tpl.bits[k] && rast.dilated[k]) hitB++;
      }
      const softF1 = (hitA / rast.count + hitB / tpl.count) / 2;
      let exactInter = 0;
      for (let k = 0; k < len; k++) {
        if (rast.bits[k] && tpl.bits[k]) exactInter++;
      }
      const exactIoU = exactInter / (rast.count + tpl.count - exactInter);
      let score = softF1 * 0.62 + exactIoU * 0.38 + tpl.bonus;
      const aspectDiff = Math.abs(rast.aspect - tpl.aspect);
      score -= aspectDiff * 0.35;
      if (holeCount === tpl.holes) {
        score += 0.16;
      } else if (Math.abs(holeCount - tpl.holes) === 1) {
        score -= 0.14;
      } else {
        score -= 0.3;
      }
      if (holeCount >= 2 && tpl.char === "8") {
        score += 0.2;
      } else if (holeCount === 1) {
        if (tpl.char === "6" && holeRelY > 0.56) score += 0.18;
        if (tpl.char === "9" && holeRelY < 0.44) score += 0.18;
        if (tpl.char === "0" && holeRelY >= 0.42 && holeRelY <= 0.58 && holeHeightRatio >= 0.45) {
          score += 0.18;
        }
        if (tpl.char === "4" && holeRelY >= 0.34 && holeRelY <= 0.62 && holeHeightRatio < 0.48) {
          score += 0.08;
        }
      }
      if (score > bestScore) {
        bestScore = score;
        bestChar = tpl.char;
      }
    }
    if (bestScore < 0.52) return null;
    return { char: bestChar, score: bestScore };
  }
  const pathCache = /* @__PURE__ */ new WeakMap();
  function recognizeFretGlyphsFromPath(pathEl) {
    const d = pathEl.getAttribute("d") || "";
    if (!d) return [];
    const cached = pathCache.get(pathEl);
    if (cached && cached.d === d) return cached.glyphs;
    const subpaths = splitSubpaths(d);
    const groups = groupGlyphSubpaths(subpaths);
    const glyphs = [];
    for (const g of groups) {
      const cls = classifyGlyph(g);
      if (!cls) continue;
      glyphs.push({
        localX: g.outer.cx,
        localY: g.outer.cy,
        width: g.outer.w,
        height: g.outer.h,
        char: cls.char,
        score: cls.score
      });
    }
    pathCache.set(pathEl, { d, glyphs });
    return glyphs;
  }
  function isElementVisible(el) {
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 || rect.height > 0;
  }
  function classifyAccentColor(color) {
    if (!color || color === "none" || color === "transparent") return null;
    const m = color.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i);
    if (!m) return null;
    const r = Number(m[1]);
    const g = Number(m[2]);
    const b = Number(m[3]);
    const a = m[4] !== void 0 ? Number(m[4]) : 1;
    if (a < 0.25) return null;
    if (g >= 110 && g > r + 35 && g > b + 20) return "green";
    if (r >= 170 && r > g + 55 && r > b + 55) return "red";
    if (b >= 150 && b > r + 45 && b > g + 15) return "blue";
    return null;
  }
  function getElementAccentColor(el) {
    const style = window.getComputedStyle(el);
    const candidates = [
      el.getAttribute("stroke"),
      style.stroke,
      style.borderColor,
      style.borderLeftColor,
      style.outlineColor,
      el.getAttribute("fill"),
      style.fill,
      style.backgroundColor
    ];
    for (const c of candidates) {
      const kind = classifyAccentColor(c);
      if (kind && c) return { kind, raw: c };
    }
    return null;
  }
  function classNameOf(el) {
    const c = el.className;
    if (typeof c === "string") return c;
    if (c && typeof c.baseVal === "string") {
      return c.baseVal;
    }
    return "";
  }
  function findActiveCursor(rows) {
    const vh = window.innerHeight;
    const candidates = [];
    let best = null;
    const consider = (el, strategy, baseScore, colorLabel = "") => {
      if (el.closest("#sfg-overlay-host")) return;
      if (!isElementVisible(el)) return;
      const rect = el.getBoundingClientRect();
      if (rect.height < 26 || rect.height > 320) return;
      if (rect.width < 1 || rect.width > 64) return;
      if (rect.height < rect.width * 1.4 && rect.width > 16) return;
      const inView = rect.bottom >= 0 && rect.top <= vh;
      const centerY = (rect.top + rect.bottom) / 2;
      let overlapsTabRow = false;
      for (const r of rows) {
        if (rect.bottom >= r.top - 30 && rect.top <= r.bottom + 30 && rect.left >= r.left - 30 && rect.right <= r.right + 30) {
          overlapsTabRow = true;
          break;
        }
      }
      const score = baseScore + (inView ? 180 : 0) + (overlapsTabRow ? 260 : 0) + (rect.width <= 26 ? 40 : 0) - Math.abs(centerY - vh * 0.42) * 0.04;
      if (candidates.length < 8) {
        candidates.push({
          tag: el.tagName.toLowerCase(),
          id: el.id || "",
          cls: classNameOf(el).slice(0, 40),
          w: Math.round(rect.width),
          h: Math.round(rect.height),
          x: Math.round(rect.left + rect.width / 2),
          top: Math.round(rect.top),
          color: colorLabel || strategy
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
          score
        };
      }
    };
    const selectorStrategies = [
      {
        name: "songsterr-use-playhead",
        selector: 'use[href*="cursor-playhead"], use[xlink\\:href*="cursor-playhead"]',
        base: 900
      },
      {
        name: "songsterr-playhead-attr",
        selector: '[id*="cursor" i], [data-testid*="cursor" i], [data-testid*="playhead" i]',
        base: 760
      },
      {
        name: "generic-cursor-class",
        selector: '.at-cursor-beat, [class*="cursor" i], [class*="playhead" i]',
        base: 640
      }
    ];
    for (const st of selectorStrategies) {
      let nodes;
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
    const searchRoots = [];
    if (rows.length > 0) {
      const parents = /* @__PURE__ */ new Set();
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
    const visited = /* @__PURE__ */ new Set();
    for (const root of searchRoots) {
      const els = root.querySelectorAll("path, rect, use, line, div");
      for (const el of Array.from(els)) {
        if (visited.has(el) || el.closest("#sfg-overlay-host")) continue;
        visited.add(el);
        const rect = el.getBoundingClientRect();
        if (rect.height < 42 || rect.height > 240) continue;
        if (rect.width < 1.5 || rect.width > 36) continue;
        if (rect.bottom < -40 || rect.top > vh + 40) continue;
        const accent = getElementAccentColor(el);
        if (!accent) continue;
        const bonus = accent.kind === "green" ? 840 : accent.kind === "red" ? 780 : 620;
        consider(el, `visual-${accent.kind}-cursor`, bonus, `${accent.kind}:${accent.raw}`);
      }
    }
    return { hit: best, candidates };
  }
  function extractHorizontalSegmentsFromPathD(d) {
    const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+)(?:[eE][-+]?\d+)?/g);
    if (!tokens) return [];
    const segments = [];
    let cmd = "";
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
        if (cmd === "Z" || cmd === "z") continue;
      }
      switch (cmd) {
        case "M":
          cx = nextNum();
          cy = nextNum();
          cmd = "L";
          break;
        case "m":
          cx += nextNum();
          cy += nextNum();
          cmd = "l";
          break;
        case "H": {
          const nx = nextNum();
          if (Math.abs(nx - cx) >= 24) {
            segments.push({ x1: Math.min(cx, nx), x2: Math.max(cx, nx), y: cy });
          }
          cx = nx;
          break;
        }
        case "h": {
          const dx = nextNum();
          const nx = cx + dx;
          if (Math.abs(dx) >= 24) {
            segments.push({ x1: Math.min(cx, nx), x2: Math.max(cx, nx), y: cy });
          }
          cx = nx;
          break;
        }
        case "V":
          cy = nextNum();
          break;
        case "v":
          cy += nextNum();
          break;
        case "L": {
          const nx = nextNum();
          const ny = nextNum();
          if (Math.abs(ny - cy) <= 1.2 && Math.abs(nx - cx) >= 24) {
            segments.push({ x1: Math.min(cx, nx), x2: Math.max(cx, nx), y: (cy + ny) / 2 });
          }
          cx = nx;
          cy = ny;
          break;
        }
        case "l": {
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
        case "C":
          i += 4;
          cx = nextNum();
          cy = nextNum();
          break;
        case "c":
          i += 4;
          cx += nextNum();
          cy += nextNum();
          break;
        case "S":
        case "Q":
          i += 2;
          cx = nextNum();
          cy = nextNum();
          break;
        case "s":
        case "q":
          i += 2;
          cx += nextNum();
          cy += nextNum();
          break;
        case "T":
          cx = nextNum();
          cy = nextNum();
          break;
        case "t":
          cx += nextNum();
          cy += nextNum();
          break;
        case "A":
          i += 5;
          cx = nextNum();
          cy = nextNum();
          break;
        case "a":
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
  function collectHorizontalLineYs(svgs) {
    const ys = [];
    for (const svg of svgs) {
      for (const line of Array.from(svg.querySelectorAll("line"))) {
        const rect = line.getBoundingClientRect();
        if (rect.width >= 30 && rect.height <= 3) {
          ys.push(rect.top + rect.height / 2);
        }
      }
      for (const r of Array.from(svg.querySelectorAll("rect, use"))) {
        const rect = r.getBoundingClientRect();
        if (rect.width >= 30 && rect.height > 0 && rect.height <= 3) {
          ys.push(rect.top + rect.height / 2);
        }
      }
      for (const p of Array.from(svg.querySelectorAll("path"))) {
        const rect = p.getBoundingClientRect();
        if (rect.width < 30) continue;
        if (rect.height <= 3) {
          ys.push(rect.top + rect.height / 2);
          continue;
        }
        const d = p.getAttribute("d");
        if (!d || d.length > 12e3) continue;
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
  function findEquallySpacedStaffGroups(rawYs) {
    if (rawYs.length < 4) return [];
    const sorted = [...rawYs].sort((a, b) => a - b);
    const clustered = [];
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
    const groups = [];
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
  function parseFretText(raw) {
    const s = raw.replace(/[\u200B-\u200D\uFEFF]/g, "").trim();
    if (!s) return null;
    const isGhost = s.startsWith("(") && s.endsWith(")");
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
  function collectTextEntries(svgs) {
    const entries = [];
    for (const svg of svgs) {
      for (const el of Array.from(svg.querySelectorAll("text"))) {
        const tspans = Array.from(el.querySelectorAll("tspan"));
        const fullRect = el.getBoundingClientRect();
        if (tspans.length >= 2 && fullRect.width > 36) {
          for (const ts of tspans) {
            const text2 = (ts.textContent || "").trim();
            if (!text2 || text2.length > 10) continue;
            const rect = ts.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) continue;
            entries.push({
              text: text2,
              cx: rect.left + rect.width / 2,
              cy: rect.top + rect.height / 2,
              rect
            });
          }
          continue;
        }
        const text = (el.textContent || "").trim();
        if (!text || text.length > 10) continue;
        if (fullRect.width <= 0 || fullRect.height <= 0) continue;
        entries.push({
          text,
          cx: fullRect.left + fullRect.width / 2,
          cy: fullRect.top + fullRect.height / 2,
          rect: fullRect
        });
      }
    }
    return entries;
  }
  function parseTabRow(svgs) {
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
        if (g.some((sy) => Math.abs(t.cy - sy) <= tol || t.rect.top <= sy && t.rect.bottom >= sy)) {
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
      beats: []
    };
  }
  function extractVoicePathNotes(svgs, stringYs, stringGap, pmRanges) {
    const voicePaths = [];
    for (const svg of svgs) {
      const direct = Array.from(svg.querySelectorAll("path[data-notes-measure]"));
      if (direct.length > 0) {
        voicePaths.push(...direct);
      } else {
        const byClass = Array.from(svg.querySelectorAll('path[class*="voice" i]'));
        voicePaths.push(...byClass);
      }
    }
    if (voicePaths.length === 0) return [];
    const perString = Array.from({ length: stringYs.length }, () => []);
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
          char: g.char
        });
      }
    }
    const rawNotes = [];
    for (let s = 0; s < perString.length; s++) {
      const list = perString[s].sort((a, b) => a.cx - b.cx);
      let i = 0;
      while (i < list.length) {
        const cur = list[i];
        const nxt = list[i + 1];
        if (nxt && (cur.char === "1" || cur.char === "2") && /^\d$/.test(nxt.char)) {
          const curRight = cur.cx + cur.w / 2;
          const nxtLeft = nxt.cx - nxt.w / 2;
          const gap = nxtLeft - curRight;
          const centerDist = nxt.cx - cur.cx;
          const combinedVal = parseInt(cur.char + nxt.char, 10);
          if (combinedVal >= 10 && combinedVal <= 24 && gap <= Math.max(4.5, cur.h * 0.45) && centerDist <= Math.max(cur.w, nxt.w) * 1.85) {
            const midX = (cur.cx + nxt.cx) / 2;
            const isPalmMute2 = pmRanges.some((r) => midX >= r.startX && midX <= r.endX);
            rawNotes.push({
              x: midX,
              note: {
                stringIndex: s,
                fret: combinedVal,
                isDead: false,
                isPalmMute: isPalmMute2
              }
            });
            i += 2;
            continue;
          }
        }
        const isDead = cur.char === "X";
        const fret = isDead ? 0 : parseInt(cur.char, 10);
        const isPalmMute = pmRanges.some((r) => cur.cx >= r.startX && cur.cx <= r.endX);
        rawNotes.push({
          x: cur.cx,
          note: {
            stringIndex: s,
            fret: Number.isFinite(fret) ? fret : 0,
            isDead,
            isPalmMute
          }
        });
        i += 1;
      }
    }
    return rawNotes;
  }
  function populateRowBeats(row) {
    const { svgs, stringYs, stringGap } = row;
    const topY = stringYs[0];
    const textEntries = collectTextEntries(svgs);
    const pmRanges = [];
    for (const t of textEntries) {
      if (/^p\.?\s*m\.?$/i.test(t.text) && t.cy < topY - 1 && t.cy > topY - stringGap * 5.5) {
        pmRanges.push({ startX: t.rect.left - 8, endX: t.rect.right + 120 });
      }
    }
    if (pmRanges.length > 0) {
      for (const svg of svgs) {
        for (const el of Array.from(svg.querySelectorAll("line, path"))) {
          const dash = el.getAttribute("stroke-dasharray") || window.getComputedStyle(el).strokeDasharray;
          if (!dash || dash === "none") continue;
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
    let rawNotes = extractVoicePathNotes(svgs, stringYs, stringGap, pmRanges);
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
            isPalmMute
          }
        });
      }
    }
    rawNotes.sort((a, b) => a.x - b.x);
    const xThreshold = Math.max(9, stringGap * 0.72);
    const beats = [];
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
          beat: { notes: [item.note] }
        });
      }
    }
    row.beats = beats;
  }
  function collectTabRows() {
    const canvasCount = document.querySelectorAll("canvas").length;
    const allSvgs = Array.from(document.querySelectorAll("svg")).filter((svg) => {
      if (svg.closest("#sfg-overlay-host")) return false;
      const rect = svg.getBoundingClientRect();
      return rect.width >= 60 && rect.height >= 40;
    });
    if (allSvgs.length === 0) {
      return { rows: [], svgCount: 0, canvasCount, sampleSvgSummary: null };
    }
    const vh = window.innerHeight;
    const entries = allSvgs.map((svg) => ({ svg, rect: svg.getBoundingClientRect() })).sort((a, b) => a.rect.top - b.rect.top || a.rect.left - b.rect.left);
    const midEntry = entries.filter((e) => e.rect.bottom >= 0 && e.rect.top <= vh).sort((a, b) => Math.abs(a.rect.top - vh * 0.35) - Math.abs(b.rect.top - vh * 0.35))[0] ?? entries[0];
    const sampleSvg = midEntry.svg;
    const sampleTexts = Array.from(sampleSvg.querySelectorAll("text, tspan")).map((el) => (el.textContent || "").trim()).filter(Boolean).slice(0, 8);
    const sampleSvgSummary = {
      tag: "svg",
      id: sampleSvg.id || "",
      cls: classNameOf(sampleSvg).slice(0, 40),
      rect: {
        w: Math.round(midEntry.rect.width),
        h: Math.round(midEntry.rect.height),
        top: Math.round(midEntry.rect.top)
      },
      counts: {
        line: sampleSvg.querySelectorAll("line").length,
        path: sampleSvg.querySelectorAll("path").length,
        rect: sampleSvg.querySelectorAll("rect").length,
        text: sampleSvg.querySelectorAll("text").length,
        tspan: sampleSvg.querySelectorAll("tspan").length,
        use: sampleSvg.querySelectorAll("use").length,
        g: sampleSvg.querySelectorAll("g").length
      },
      sampleTexts
    };
    const svgGroups = [];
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
    const rows = [];
    for (const grp of svgGroups) {
      const parsed = parseTabRow(grp);
      if (parsed && parsed.stringYs.length >= 4) {
        rows.push(parsed);
      }
    }
    return { rows, svgCount: allSvgs.length, canvasCount, sampleSvgSummary };
  }
  function adjustTuningForStringCount(baseTuning, stringCount) {
    if (baseTuning.length === stringCount) return baseTuning;
    if (stringCount === 4) return [43, 38, 33, 28];
    if (stringCount === 5) return [43, 38, 33, 28, 23];
    if (stringCount === 7) return [64, 59, 55, 50, 45, 40, 35];
    if (stringCount === 8) return [64, 59, 55, 50, 45, 40, 35, 30];
    return baseTuning.slice(0, stringCount);
  }
  function buildActiveRowDebug(row) {
    const texts = collectTextEntries(row.svgs);
    const useHrefs = [];
    for (const svg of row.svgs) {
      for (const u of Array.from(svg.querySelectorAll("use"))) {
        const h = u.getAttribute("href") || u.getAttribute("xlink:href") || "";
        if (h && useHrefs.length < 15) useHrefs.push(h);
      }
    }
    const fretLikeTexts = texts.filter((t) => parseFretText(t.text) !== null).slice(0, 20).map((t) => ({
      t: t.text,
      x: Math.round(t.cx),
      y: Math.round(t.cy),
      h: Math.round(t.rect.height)
    }));
    const parent = row.svgs[0]?.parentElement;
    const parentChildTags = parent ? Array.from(parent.children).slice(0, 12).map((c) => `${c.tagName.toLowerCase()}.${classNameOf(c).slice(0, 24)}`) : [];
    let voicePathCount = 0;
    for (const svg of row.svgs) {
      voicePathCount += svg.querySelectorAll('path[data-notes-measure], path[class*="voice" i]').length;
    }
    const firstBeats = row.beats.slice(0, 6).map(
      (b) => `@x${Math.round(b.x)}:` + b.beat.notes.map((n) => `s${n.stringIndex + 1}=${n.isDead ? "X" : n.fret}`).join(",")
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
        h: Math.round(t.rect.height)
      })),
      fretLikeTexts,
      sampleUseHrefs: useHrefs,
      parentChildTags
    };
  }
  function readSongsterrState(preferredTuning) {
    const { rows, svgCount, canvasCount, sampleSvgSummary } = collectTabRows();
    const { hit: cursor, candidates: cursorCandidates } = findActiveCursor(rows);
    const emptyMute = analyzeSimpleMuteGuide(null, null, preferredTuning);
    if (rows.length === 0) {
      return {
        status: "waiting-tab",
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
          cursorStrategy: cursor?.strategy ?? "none",
          cursorRect: cursor ? {
            x: Math.round(cursor.x),
            top: Math.round(cursor.top),
            height: Math.round(cursor.height),
            width: Math.round(cursor.width)
          } : null,
          rowCount: 0,
          stringCount: preferredTuning.length,
          beatCount: 0,
          currentBeatIndex: -1,
          matchedTabLabel: false,
          sampleSvgSummary,
          activeRowDebug: null,
          cursorCandidates
        }
      };
    }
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
    populateRowBeats(activeRow);
    if (nextRow) populateRowBeats(nextRow);
    const activeRowDebug = buildActiveRowDebug(activeRow);
    const stringCount = activeRow.stringYs.length;
    const effectiveTuning = adjustTuningForStringCount(preferredTuning, stringCount);
    const combinedBeats = [...activeRow.beats];
    const activeRowBeatCount = activeRow.beats.length;
    if (nextRow && nextRow.beats.length > 0) {
      combinedBeats.push(...nextRow.beats.slice(0, 4));
    }
    if (combinedBeats.length === 0) {
      return {
        status: cursor ? "tracking" : "waiting-cursor",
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
          cursorStrategy: cursor?.strategy ?? "none",
          cursorRect: cursor ? {
            x: Math.round(cursor.x),
            top: Math.round(cursor.top),
            height: Math.round(cursor.height),
            width: Math.round(cursor.width)
          } : null,
          rowCount: rows.length,
          stringCount,
          beatCount: 0,
          currentBeatIndex: -1,
          matchedTabLabel: true,
          sampleSvgSummary,
          activeRowDebug,
          cursorCandidates
        }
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
      status: cursor ? "tracking" : "waiting-cursor",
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
        cursorStrategy: cursor?.strategy ?? "none",
        cursorRect: cursor ? {
          x: Math.round(cursor.x),
          top: Math.round(cursor.top),
          height: Math.round(cursor.height),
          width: Math.round(cursor.width)
        } : null,
        rowCount: rows.length,
        stringCount,
        beatCount: activeRowBeatCount,
        currentBeatIndex: currentIdx,
        matchedTabLabel: true,
        sampleSvgSummary,
        activeRowDebug,
        cursorCandidates
      }
    };
  }
  const STORAGE_KEY = "sfg_overlay_settings_v2";
  const DEFAULT_SETTINGS = {
    minimized: false,
    showNext: true,
    showMuteGuide: true,
    compact: true,
    translucent: false,
    dockPosition: "top",
    floatX: 20,
    floatY: 20,
    tuningKey: "std",
    showDiagnostics: false,
    demoIndex: -1
  };
  function loadSettings() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return DEFAULT_SETTINGS;
      return { ...DEFAULT_SETTINGS, ...JSON.parse(raw), demoIndex: -1 };
    } catch {
      return DEFAULT_SETTINGS;
    }
  }
  function saveSettings(s) {
    try {
      const persist = { ...s };
      delete persist.demoIndex;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(persist));
    } catch {
    }
  }
  function bootstrap() {
    if (document.getElementById("sfg-overlay-host")) return;
    const ui = new OverlayUI(loadSettings(), (nextSettings) => {
      saveSettings(nextSettings);
    });
    try {
      ui.update(readSongsterrState(ui.getPreferredTuning()), true);
    } catch {
    }
    let lastTick = 0;
    const tick = (now) => {
      if (now - lastTick >= 80) {
        lastTick = now;
        if (!ui.getSettings().minimized) {
          try {
            const snapshot = readSongsterrState(ui.getPreferredTuning());
            ui.update(snapshot);
          } catch {
          }
        }
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootstrap, { once: true });
  } else {
    bootstrap();
  }
})();
