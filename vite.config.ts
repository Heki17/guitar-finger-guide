import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { alphaTab } from '@coderline/alphatab-vite';

// alphaTab プラグイン: Web Worker / AudioWorklet の設定と、
// フォント(Bravura)・SoundFont(SONiVOX)を /font, /soundfont に配置してくれる
export default defineConfig({
  plugins: [react(), alphaTab()],
});
