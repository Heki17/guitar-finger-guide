import {
  DROP_D_TUNING,
  HALF_STEP_DOWN_TUNING,
  STANDARD_BASS_TUNING,
  STANDARD_GUITAR_TUNING,
  analyzeSimpleMuteGuide,
  fingerSimpleBeat,
  guessChordName,
  type SimpleBeat,
} from '../guide/core';
import { FINGER_COLORS, FINGER_NAMES, renderFretboardSvg } from '../guide/fretboardSvg';
import type { SongsterrReadSnapshot } from './songsterrDomReader';

export interface OverlaySettings {
  minimized: boolean;
  showNext: boolean;
  showMuteGuide: boolean;
  compact: boolean;
  translucent: boolean;
  /** 表示位置: top=画面上固定 (Songsterr コントロールパネル非干渉), bottom=画面下左寄せ, float=ドラッグ自由移動 */
  dockPosition: 'top' | 'bottom' | 'float';
  floatX: number;
  floatY: number;
  tuningKey: 'std' | 'dropd' | 'eb' | 'bass';
  showDiagnostics: boolean;
  demoIndex: number; // -1 = 実画面連動, 0..N = デモコードプレビュー
}

export const TUNING_PRESETS: Record<OverlaySettings['tuningKey'], { label: string; tuning: number[] }> = {
  std: { label: 'Standard (E)', tuning: STANDARD_GUITAR_TUNING },
  dropd: { label: 'Drop D', tuning: DROP_D_TUNING },
  eb: { label: 'Half-Step (Eb)', tuning: HALF_STEP_DOWN_TUNING },
  bass: { label: 'Bass (4弦)', tuning: STANDARD_BASS_TUNING },
};

const DEMO_BEATS: Array<{ label: string; beat: SimpleBeat }> = [
  {
    label: 'C (6弦親指ミュート)',
    beat: {
      chordLabel: 'C',
      notes: [
        { stringIndex: 0, fret: 0 },
        { stringIndex: 1, fret: 1 },
        { stringIndex: 2, fret: 0 },
        { stringIndex: 3, fret: 2 },
        { stringIndex: 4, fret: 3 },
      ],
    },
  },
  {
    label: 'F (1F セーハ)',
    beat: {
      chordLabel: 'F',
      notes: [
        { stringIndex: 0, fret: 1 },
        { stringIndex: 1, fret: 1 },
        { stringIndex: 2, fret: 2 },
        { stringIndex: 3, fret: 3 },
        { stringIndex: 4, fret: 3 },
        { stringIndex: 5, fret: 1 },
      ],
    },
  },
  {
    label: 'E5 パワーコード (P.M.)',
    beat: {
      chordLabel: 'E5',
      notes: [
        { stringIndex: 4, fret: 2, isPalmMute: true },
        { stringIndex: 5, fret: 0, isPalmMute: true },
      ],
    },
  },
  {
    label: '全弦ブラッシング',
    beat: {
      notes: [
        { stringIndex: 0, fret: 0, isDead: true },
        { stringIndex: 1, fret: 0, isDead: true },
        { stringIndex: 2, fret: 0, isDead: true },
        { stringIndex: 3, fret: 0, isDead: true },
        { stringIndex: 4, fret: 0, isDead: true },
        { stringIndex: 5, fret: 0, isDead: true },
      ],
    },
  },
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

function esc(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export class OverlayUI {
  private host: HTMLDivElement;
  private shadow: ShadowRoot;
  private rootEl: HTMLDivElement;
  private settings: OverlaySettings;
  private lastRenderKey = '';
  private lastSnapshot: SongsterrReadSnapshot | null = null;
  private dragState: { startX: number; startY: number; origX: number; origY: number } | null = null;

  constructor(initial: OverlaySettings, private onSettingsChange: (s: OverlaySettings) => void) {
    this.settings = { ...initial };
    this.host = document.createElement('div');
    this.host.id = 'sfg-overlay-host';
    this.shadow = this.host.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = OVERLAY_CSS;
    this.shadow.appendChild(style);

    this.rootEl = document.createElement('div');
    this.shadow.appendChild(this.rootEl);

    this.rootEl.addEventListener('click', (e) => this.handleClick(e));
    this.rootEl.addEventListener('change', (e) => this.handleChange(e));
    this.rootEl.addEventListener('pointerdown', (e) => this.handlePointerDown(e));
    window.addEventListener('pointermove', (e) => this.handlePointerMove(e));
    window.addEventListener('pointerup', () => this.handlePointerUp());

    document.documentElement.appendChild(this.host);
  }

  public getSettings(): OverlaySettings {
    return this.settings;
  }

  public getPreferredTuning(): number[] {
    return TUNING_PRESETS[this.settings.tuningKey].tuning;
  }

  public update(snapshot: SongsterrReadSnapshot, force = false): void {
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
      d: this.settings.showDiagnostics ? snapshot.diagnostics : null,
    });

    if (!force && renderKey === this.lastRenderKey) return;
    this.lastRenderKey = renderKey;

    if (this.settings.minimized) {
      this.rootEl.innerHTML = `<button class="fab" data-action="toggle-min">🎸 Finger Guide を開く</button>`;
      return;
    }

    const statusBadge = isDemo
      ? `<span class="status-pill demo">🧪 テスト表示: ${esc(DEMO_BEATS[this.settings.demoIndex % DEMO_BEATS.length].label)}</span>`
      : snapshot.status === 'tracking'
      ? `<span class="status-pill tracking">🟢 連動中 (${snapshot.diagnostics.beatCount}拍)</span>`
      : snapshot.status === 'waiting-cursor'
      ? `<span class="status-pill">🟡 再生すると自動連動</span>`
      : `<span class="status-pill">⚪ タブ譜を検出待ち</span>`;

    const usedFingers = new Set((current?.notes ?? []).map((n) => n.finger as number).filter((f) => f > 0));
    const legendHtml =
      [1, 2, 3, 4]
        .map(
          (f) =>
            `<span class="legend-item ${usedFingers.has(f) ? 'active' : ''}"><i style="background:${FINGER_COLORS[f]}">${f}</i>${FINGER_NAMES[f]}</span>`
        )
        .join('') +
      `<span class="legend-item"><i style="background:#0f172a;border:1.5px solid #38bdf8;color:#38bdf8">0</i>開放</span>` +
      `<span class="legend-item"><i style="background:#7f1d1d;border:1.5px solid #ef4444;color:#fff">✕</i>ミュート</span>`;

    const fretboardHtml = renderFretboardSvg({
      current,
      next,
      showNext: this.settings.showNext,
      tuning: effectiveTuning,
      muteInfo,
    });

    const muteListHtml =
      muteInfo.stringAdvices.length > 0
        ? `<ul class="mute-list">${muteInfo.stringAdvices
            .map(
              (a) =>
                `<li class="mute-item"><span class="mute-str">${a.stringNumber}弦</span><span class="mute-tag">${esc(a.badge)}</span><span class="mute-txt">${esc(a.shortAdvice)}</span></li>`
            )
            .join('')}</ul>`
        : muteInfo.isPalmMute
        ? `<div class="mute-txt">右手の手のひら端をブリッジ付近に軽く当ててピッキングします。</div>`
        : `<div class="mute-ok">🟢 発音弦のみ。不要な共鳴がないよう鳴らしましょう。</div>`;

    const muteCardHtml = this.settings.showMuteGuide
      ? `<div class="mute-card">
          <div class="mute-head">
            <span>🔇 ミュート指示</span>
            ${muteInfo.isPalmMute ? '<span class="badge-pm">右手 P.M.</span>' : ''}
            ${muteInfo.isAllDead ? '<span class="badge-brush">ブラッシング</span>' : ''}
          </div>
          ${muteListHtml}
          <div class="mute-summary">${esc(muteInfo.summary)}</div>
        </div>`
      : '';

    const diag = snapshot.diagnostics;
    const diagHtml = this.settings.showDiagnostics
      ? `<div class="diag-panel">
          <span>SVG:${diag.svgCount}</span>
          <span>Cursor:${diag.cursorFound ? `${diag.cursorStrategy} (x=${diag.cursorRect?.x}, h=${diag.cursorRect?.height})` : '未検出'}</span>
          <span>Rows:${diag.rowCount}</span>
          <span>Strings:${diag.stringCount}</span>
          <span>Beats:${diag.beatCount} (idx=${diag.currentBeatIndex})</span>
          <button data-action="copy-diag">📋 診断をコピー</button>
          <button data-action="cycle-demo">${isDemo ? '▶ 実画面連動へ戻す' : '🧪 テストコード確認'}</button>
          ${isDemo ? '<button data-action="next-demo">次のテスト ⏭</button>' : ''}
        </div>`
      : '';

    const tuningOptions = (Object.keys(TUNING_PRESETS) as OverlaySettings['tuningKey'][])
      .map(
        (k) =>
          `<option value="${k}" ${this.settings.tuningKey === k ? 'selected' : ''}>${esc(TUNING_PRESETS[k].label)}</option>`
      )
      .join('');

    // 初心者向けに「何弦の何フレットをどの指で押さえるか」を色付きチップで一覧化
    const chips: string[] = [];
    if (muteInfo.isAllDead) {
      chips.push(`<span class="fchip mute"><i>✕</i>全弦ブラッシング（軽く触れてストローク）</span>`);
    } else if (current) {
      if (current.barre) {
        const b = current.barre;
        chips.push(
          `<span class="fchip"><i style="background:${FINGER_COLORS[1]}">1</i>${b.fromString + 1}〜${b.toString + 1}弦 ${b.fret}F セーハ</span>`
        );
      }
      const fretted = [...current.notes]
        .filter((n) => n.finger > 0 && !(current.barre && n.finger === 1 && n.fret === current.barre.fret))
        .sort((a, b) => a.finger - b.finger || a.stringIndex - b.stringIndex);
      for (const n of fretted) {
        chips.push(
          `<span class="fchip"><i style="background:${FINGER_COLORS[n.finger]}">${n.finger}</i>${n.stringIndex + 1}弦 ${n.fret}F</span>`
        );
      }
      const opens = current.notes
        .filter((n) => n.finger === 0)
        .map((n) => n.stringIndex + 1)
        .sort((a, b) => a - b);
      if (opens.length > 0) {
        chips.push(`<span class="fchip open"><i>0</i>${opens.join('・')}弦 開放</span>`);
      }
      if (muteInfo.stringAdvices.length > 0) {
        const mText = muteInfo.stringAdvices.map((a) => `${a.stringNumber}弦(${a.badge})`).join(' / ');
        chips.push(`<span class="fchip mute"><i>✕</i>${esc(mText)}</span>`);
      }
    }
    const chipsBarHtml =
      chips.length > 0
        ? `<div class="chips-bar"><span class="chips-label">押さえ方:</span>${chips.join('')}</div>`
        : '';

    const posLabel =
      this.settings.dockPosition === 'top'
        ? '⬆ 上固定'
        : this.settings.dockPosition === 'bottom'
        ? '⬇ 下(左寄)'
        : '✋ 自由移動';
    const floatStyle =
      this.settings.dockPosition === 'float'
        ? `style="left:${Math.max(8, Math.min(window.innerWidth - 180, this.settings.floatX))}px;top:${Math.max(8, Math.min(window.innerHeight - 100, this.settings.floatY))}px"`
        : '';

    this.rootEl.innerHTML = `
      <div class="dock pos-${this.settings.dockPosition} ${this.settings.compact ? 'compact' : ''} ${this.settings.translucent ? 'translucent' : ''}" ${floatStyle}>
        <div class="bar">
          <span class="brand">${this.settings.dockPosition === 'float' ? '✥ ' : ''}🎸 Finger Guide</span>
          ${statusBadge}
          <div class="controls">
            <select data-action="tuning" aria-label="チューニング">${tuningOptions}</select>
            <button data-action="cycle-pos" title="配置切替 (上固定 / 下左寄せ / ドラッグ自由移動)">${posLabel}</button>
            <button class="${this.settings.showNext ? 'on' : ''}" data-action="toggle-next">次の指</button>
            <button class="${this.settings.showMuteGuide ? 'on' : ''}" data-action="toggle-mute">🔇 ミュート</button>
            <button class="${this.settings.translucent ? 'on' : ''}" data-action="toggle-trans">半透明</button>
            <button class="${this.settings.compact ? 'on' : ''}" data-action="toggle-compact">${this.settings.compact ? '標準サイズ' : 'コンパクト'}</button>
            <button class="${this.settings.showDiagnostics ? 'on' : ''}" data-action="toggle-diag">🔧 診断</button>
            <button data-action="toggle-min">▲ 隠す</button>
          </div>
        </div>
        ${chipsBarHtml}
        <div class="body">
          <div class="info">
            <div class="chord-row">
              <span class="tag">今</span>
              <span class="chord-now">${esc(currentChord ?? (muteInfo.isAllDead ? '✕' : current?.notes.length ? '単音' : '—'))}</span>
            </div>
            ${
              this.settings.showNext
                ? `<div class="chord-row"><span class="tag">次</span><span class="chord-next">${esc(nextChord ?? (next?.isAllDead ? '✕' : next?.notes.length ? '単音' : '—'))}</span></div>`
                : ''
            }
            <div class="pos">
              ポジション: <b>${current?.position ?? 1}</b>F
              ${current?.barre ? `<span class="barre-tag">セーハ ${current.barre.fret}F</span>` : ''}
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

  private handleClick(e: Event): void {
    const target = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-action]');
    if (!target) return;
    const action = target.dataset.action;

    if (action === 'toggle-min') {
      this.settings = { ...this.settings, minimized: !this.settings.minimized };
    } else if (action === 'toggle-next') {
      this.settings = { ...this.settings, showNext: !this.settings.showNext };
    } else if (action === 'toggle-mute') {
      this.settings = { ...this.settings, showMuteGuide: !this.settings.showMuteGuide };
    } else if (action === 'toggle-compact') {
      this.settings = { ...this.settings, compact: !this.settings.compact };
    } else if (action === 'toggle-trans') {
      this.settings = { ...this.settings, translucent: !this.settings.translucent };
    } else if (action === 'cycle-pos') {
      const order: OverlaySettings['dockPosition'][] = ['top', 'float', 'bottom'];
      const nextPos = order[(order.indexOf(this.settings.dockPosition) + 1) % order.length];
      this.settings = { ...this.settings, dockPosition: nextPos };
    } else if (action === 'toggle-diag') {
      this.settings = { ...this.settings, showDiagnostics: !this.settings.showDiagnostics };
    } else if (action === 'cycle-demo') {
      this.settings = { ...this.settings, demoIndex: this.settings.demoIndex >= 0 ? -1 : 0 };
    } else if (action === 'next-demo') {
      this.settings = { ...this.settings, demoIndex: (this.settings.demoIndex + 1) % DEMO_BEATS.length };
    } else if (action === 'copy-diag' && this.lastSnapshot) {
      const payload = JSON.stringify(
        { url: location.href, ua: navigator.userAgent, diag: this.lastSnapshot.diagnostics },
        null,
        2
      );
      navigator.clipboard?.writeText(payload).catch(() => {});
      target.textContent = '✅ コピー済み';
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

  private handleChange(e: Event): void {
    const target = e.target as HTMLSelectElement | null;
    if (!target || target.dataset.action !== 'tuning') return;
    this.settings = {
      ...this.settings,
      tuningKey: target.value as OverlaySettings['tuningKey'],
    };
    this.onSettingsChange(this.settings);
    if (this.lastSnapshot) this.update(this.lastSnapshot, true);
  }

  private handlePointerDown(e: PointerEvent): void {
    if (this.settings.dockPosition !== 'float') return;
    const target = e.target as HTMLElement | null;
    if (!target || target.closest('button, select, input, a')) return;
    if (!target.closest('.bar')) return;
    this.dragState = {
      startX: e.clientX,
      startY: e.clientY,
      origX: this.settings.floatX,
      origY: this.settings.floatY,
    };
  }

  private handlePointerMove(e: PointerEvent): void {
    if (!this.dragState) return;
    const dx = e.clientX - this.dragState.startX;
    const dy = e.clientY - this.dragState.startY;
    const nextX = Math.max(8, Math.min(window.innerWidth - 180, Math.round(this.dragState.origX + dx)));
    const nextY = Math.max(8, Math.min(window.innerHeight - 100, Math.round(this.dragState.origY + dy)));
    this.settings = { ...this.settings, floatX: nextX, floatY: nextY };
    const dock = this.rootEl.querySelector<HTMLElement>('.dock');
    if (dock) {
      dock.style.left = `${nextX}px`;
      dock.style.top = `${nextY}px`;
    }
  }

  private handlePointerUp(): void {
    if (!this.dragState) return;
    this.dragState = null;
    this.onSettingsChange(this.settings);
  }

  public destroy(): void {
    this.host.remove();
  }
}
