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
          <h2>🎼 譜面の読み込み・Songsterr 案内</h2>
          <button className="close-btn" onClick={onClose} aria-label="閉じる">
            ✕
          </button>
        </div>

        <div className="modal-body">
          {/* 1. .gp / MusicXML 読み込み案内 */}
          <section className="guide-section">
            <h3>📂 手元のタブ譜ファイルを読み込む（おすすめ）</h3>
            <p className="section-desc">
              お手元の Guitar Pro / MusicXML ファイルを読み込むと、指ガイド・ミュートガイド・シンセ再生・パート切り替えのすべての機能で練習できます。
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
              <span className="dropzone-icon">🎸</span>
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

          <div className="divider">
            <span>Songsterr で探す場合</span>
          </div>

          {/* 2. Songsterr 公式サイトへの案内 */}
          <section className="guide-section">
            <div className="notice-box">
              <strong>ℹ️ Songsterr 直接取得について</strong>
              <p>
                Songsterr のアクセスポリシーにより、アプリ内からの自動検索・譜面取得は制限されています。Songsterr の曲は公式サイトまたは公式アプリで直接開いてください。
              </p>
            </div>
            <form className="search-form" onSubmit={handleOpenSongsterr}>
              <div className="input-row">
                <input
                  type="text"
                  placeholder="曲名やアーティスト名 (空欄のままでも公式トップを開けます)"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                <button type="submit" className="songsterr-btn">
                  🌐 Songsterr で開く ↗
                </button>
              </div>
            </form>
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
