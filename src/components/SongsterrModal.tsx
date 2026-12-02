import { useState } from 'react';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onSelectFile: (file: File) => void;
  onLoadSample: () => void;
}

export function SongsterrModal({ isOpen, onClose, onSelectFile, onLoadSample }: Props) {
  const [tab, setTab] = useState<'overlay' | 'local'>('overlay');
  const [query, setQuery] = useState('');
  const [dropActive, setDropActive] = useState(false);
  const [copyState, setCopyState] = useState<'idle' | 'copying' | 'copied' | 'error'>('idle');

  if (!isOpen) return null;

  const trimmedQuery = query.trim();
  const songsterrUrl = trimmedQuery
    ? `https://www.songsterr.com/?pattern=${encodeURIComponent(trimmedQuery)}`
    : 'https://www.songsterr.com/';

  const handleCopyScript = async () => {
    setCopyState('copying');
    try {
      const res = await fetch('/songsterr-finger-guide.user.js');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      await navigator.clipboard.writeText(text);
      setCopyState('copied');
      setTimeout(() => setCopyState('idle'), 2500);
    } catch {
      setCopyState('error');
      setTimeout(() => setCopyState('idle'), 3000);
    }
  };

  const handleFile = (file: File | undefined) => {
    if (!file) return;
    onSelectFile(file);
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-content modal-wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>📱 Songsterr オーバーレイ & 譜面読み込み</h2>
          <button className="close-btn" onClick={onClose} aria-label="閉じる">
            ✕
          </button>
        </div>

        {/* タブ切替 */}
        <div className="modal-tabs">
          <button
            type="button"
            className={`modal-tab ${tab === 'overlay' ? 'active' : ''}`}
            onClick={() => setTab('overlay')}
          >
            📱 Songsterr オーバーレイ (iPad / PC)
          </button>
          <button
            type="button"
            className={`modal-tab ${tab === 'local' ? 'active' : ''}`}
            onClick={() => setTab('local')}
          >
            📂 手元の .gp ファイルを開く
          </button>
        </div>

        <div className="modal-body">
          {tab === 'overlay' ? (
            <>
              <div className="hero-banner">
                <div>
                  <strong>Songsterr の画面下に「指ガイド＋ミュートガイド」を重ねて表示できます</strong>
                  <p>
                    初回だけ iPad の Safari にスクリプトを入れれば、あとは普段通り Songsterr を開くだけで自動表示されます。
                  </p>
                </div>
                <a className="demo-pill" href="/overlay-demo.html" target="_blank" rel="noopener noreferrer">
                  👀 動きをデモで見る ↗
                </a>
              </div>

              {/* 3ステップ導入カード */}
              <div className="steps-grid">
                <div className="step-card">
                  <div className="step-num">STEP 1</div>
                  <h4>拡張アプリを入れる（初回のみ）</h4>
                  <p>
                    iPad は App Store の無料アプリ <strong>「Userscripts」</strong> を入れ、
                    「設定 → アプリ → Safari → 機能拡張」でオン（<code>songsterr.com</code> を許可）にします。
                  </p>
                  <p className="step-sub">※ PC は Chrome / Edge に「Tampermonkey」を入れます</p>
                </div>

                <div className="step-card">
                  <div className="step-num">STEP 2</div>
                  <h4>オーバーレイ用スクリプトを登録</h4>
                  <p>
                    iPad の「Userscripts」アプリで <strong>「＋ → New Javascript」</strong> を押し、下のボタンでコピーした内容をそのまま貼り付けて保存するのが一番かんたんです。
                  </p>
                  <div className="step-actions">
                    <button
                      type="button"
                      className="songsterr-btn"
                      onClick={handleCopyScript}
                      disabled={copyState === 'copying'}
                    >
                      {copyState === 'copied'
                        ? '✅ コピーしました！'
                        : copyState === 'copying'
                        ? '読み込み中…'
                        : copyState === 'error'
                        ? 'コピー失敗（下から保存）'
                        : '📋 スクリプトをコピー'}
                    </button>
                    <a
                      className="cta-secondary"
                      href="/songsterr-finger-guide.user.js"
                      download="songsterr-finger-guide.user.js"
                    >
                      ⬇ .user.js 保存
                    </a>
                  </div>
                </div>

                <div className="step-card">
                  <div className="step-num">STEP 3</div>
                  <h4>Songsterr を開いて再生！</h4>
                  <p>曲名を入れて下のボタンから Songsterr を開くと、画面下に自動で指ガイドが表示されます。</p>
                  <div className="input-row">
                    <input
                      type="text"
                      placeholder="曲名やアーティスト (空欄でもOK)"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                    <a
                      className="songsterr-btn cta-link"
                      href={songsterrUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      🌐 Songsterr を開く ↗
                    </a>
                  </div>
                </div>
              </div>
            </>
          ) : (
            <>
              <section className="guide-section">
                <h3>📂 お手元のタブ譜ファイルをこのアプリで開く</h3>
                <p className="section-desc">
                  Guitar Pro / MusicXML ファイルを読み込むと、内蔵シンセ音源・メトロノーム・指ガイド・ミュートガイドがすべてブラウザ内で動作します。
                </p>
                <label
                  className={`dropzone ${dropActive ? 'active' : ''}`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDropActive(true);
                  }}
                  onDragLeave={() => setDropActive(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDropActive(false);
                    handleFile(e.dataTransfer.files[0]);
                  }}
                >
                  <span className="dropzone-icon">📂</span>
                  <span className="dropzone-title">クリックしてファイルを選択、またはここにドロップ</span>
                  <span className="dropzone-formats">対応形式: .gp / .gp3 / .gp4 / .gp5 / .gpx / .musicxml / .xml / .mxl</span>
                  <input
                    type="file"
                    accept=".gp,.gp3,.gp4,.gp5,.gpx,.musicxml,.xml,.mxl"
                    onChange={(e) => handleFile(e.target.files?.[0])}
                    hidden
                  />
                </label>
              </section>

              <div className="modal-footer-actions">
                <button
                  type="button"
                  onClick={() => {
                    onLoadSample();
                    onClose();
                  }}
                >
                  🎵 サンプル曲（C - Am - F - G）を読み込む
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
