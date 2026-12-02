import { useState } from 'react';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onSelectFile: (file: File) => void;
  onLoadSample: () => void;
}

export function SongsterrModal({ isOpen, onClose, onSelectFile, onLoadSample }: Props) {
  const [query, setQuery] = useState('');
  const [dropActive, setDropActive] = useState(false);

  if (!isOpen) return null;

  const handleOpenSongsterr = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    const url = trimmed
      ? `https://www.songsterr.com/?pattern=${encodeURIComponent(trimmed)}`
      : 'https://www.songsterr.com/';
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleFile = (file: File | undefined) => {
    if (!file) return;
    onSelectFile(file);
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-content" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>📱 Songsterr オーバーレイ (iPad / PC) & 譜面読み込み</h2>
          <button className="close-btn" onClick={onClose} aria-label="閉じる">
            ✕
          </button>
        </div>

        <div className="modal-body">
          {/* 1. iPad Safari / PC 用 Songsterr オーバーレイ (Userscript) */}
          <section className="guide-section">
            <h3>📱 Songsterr 画面に指ガイドを重ねる（iPad Safari / PC 対応）</h3>
            <p className="section-desc">
              Songsterr 公式サイトで好きな曲を再生しながら、画面下に <strong>指番号・次の指・ミュートガイド</strong> をリアルタイム重ね表示できるユーザースクリプトです。
            </p>
            <div className="overlay-cta-row">
              <a
                className="songsterr-btn cta-link"
                href="/songsterr-finger-guide.user.js"
                download="songsterr-finger-guide.user.js"
              >
                ⬇ Userscript をダウンロード (.user.js)
              </a>
              <a className="cta-secondary" href="/overlay-demo.html" target="_blank" rel="noopener noreferrer">
                ▶ 連動デモを試す ↗
              </a>
            </div>

            <div className="notice-box">
              <strong>📘 iPad（Safari）での導入手順（無料・Mac不要）</strong>
              <ol className="install-steps">
                <li>
                  App Store で無料アプリ <strong>「Userscripts」</strong> をインストール
                </li>
                <li>
                  iPad の「設定」→「アプリ」→「Safari」→「機能拡張」→「Userscripts」をオンにし、<code>songsterr.com</code> を許可
                </li>
                <li>
                  上のボタンから <code>songsterr-finger-guide.user.js</code> をダウンロードし、「Userscripts」アプリで指定したフォルダ（ファイルアプリ）へ保存
                </li>
                <li>
                  Safari で Songsterr を開くと画面下に指ガイドが自動表示されます（PC は Tampermonkey 等へ読み込み）
                </li>
              </ol>
            </div>

            <form className="search-form" onSubmit={handleOpenSongsterr}>
              <div className="input-row">
                <input
                  type="text"
                  placeholder="Songsterr で開く曲名・アーティスト (空欄でもトップを開けます)"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                <button type="submit">🌐 Songsterr を開く ↗</button>
              </div>
            </form>
          </section>

          <div className="divider">
            <span>または、このアプリで手元の .gp ファイルを開く</span>
          </div>

          {/* 2. .gp / MusicXML 読み込み案内 */}
          <section className="guide-section">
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

          {/* 3. サンプル曲ショートカット */}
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
        </div>
      </div>
    </div>
  );
}
