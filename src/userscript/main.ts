import { OverlayUI, type OverlaySettings } from './overlayUi';
import { readSongsterrState } from './songsterrDomReader';

const STORAGE_KEY = 'sfg_overlay_settings_v2';

const DEFAULT_SETTINGS: OverlaySettings = {
  minimized: false,
  showNext: true,
  showMuteGuide: true,
  compact: true,
  translucent: false,
  dockPosition: 'top',
  floatX: 20,
  floatY: 20,
  tuningKey: 'std',
  showDiagnostics: false,
  demoIndex: -1,
};

function loadSettings(): OverlaySettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw), demoIndex: -1 };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function saveSettings(s: OverlaySettings): void {
  try {
    const persist: Partial<OverlaySettings> = { ...s };
    delete persist.demoIndex;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(persist));
  } catch {
    // ignore storage errors in private mode
  }
}

function bootstrap(): void {
  if (document.getElementById('sfg-overlay-host')) return;

  const ui = new OverlayUI(loadSettings(), (nextSettings) => {
    saveSettings(nextSettings);
  });

  // 初回描画 (最小化状態でも FAB を必ず表示する)
  try {
    ui.update(readSongsterrState(ui.getPreferredTuning()), true);
  } catch {
    // ignore initial read error
  }

  // 80ms 間隔 (約12fps) で現在表示中のタブ譜カーソルを読み取る (iPad のバッテリー消費を抑えつつ滑らかに追従)
  let lastTick = 0;
  const tick = (now: number) => {
    if (now - lastTick >= 80) {
      lastTick = now;
      if (!ui.getSettings().minimized) {
        try {
          const snapshot = readSongsterrState(ui.getPreferredTuning());
          ui.update(snapshot);
        } catch {
          // DOM 遷移中の一時エラーは無視
        }
      }
    }
    requestAnimationFrame(tick);
  };

  requestAnimationFrame(tick);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap, { once: true });
} else {
  bootstrap();
}
