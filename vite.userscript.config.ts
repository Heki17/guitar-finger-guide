import { defineConfig, type Plugin } from 'vite';

const USERSCRIPT_BANNER = `// ==UserScript==
// @name         Songsterr Finger Guide (iPad / PC)
// @namespace    https://guitar-finger-guide.vercel.app/
// @version      0.1.0
// @description  Songsterr のタブ譜に初心者向けの押さえる指ガイド・ミュートガイド（親指/指の腹/P.M./ブラッシング）を重ねて表示します。
// @author       Finger Guide
// @match        https://www.songsterr.com/*
// @match        https://songsterr.com/*
// @grant        none
// @run-at       document-idle
// @downloadURL  https://guitar-finger-guide.vercel.app/songsterr-finger-guide.user.js
// @updateURL    https://guitar-finger-guide.vercel.app/songsterr-finger-guide.user.js
// ==/UserScript==
`;

function userscriptBannerPlugin(): Plugin {
  return {
    name: 'userscript-banner',
    generateBundle(_options, bundle) {
      for (const item of Object.values(bundle)) {
        if (item.type === 'chunk') {
          item.code = `${USERSCRIPT_BANNER}\n${item.code}`;
        }
      }
    },
  };
}

export default defineConfig({
  publicDir: false,
  plugins: [userscriptBannerPlugin()],
  build: {
    outDir: 'public',
    emptyOutDir: false,
    minify: false,
    lib: {
      entry: 'src/userscript/main.ts',
      name: 'SongsterrFingerGuide',
      formats: ['iife'],
      fileName: () => 'songsterr-finger-guide.user.js',
    },
  },
});
