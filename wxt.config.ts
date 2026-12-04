import { defineConfig } from 'wxt';

export default defineConfig({
  outDir: '.output',
  manifest: {
    name: 'TwoTrack',
    description: '同時顯示兩軌字幕（雙軌自繪）— Dual subtitles for Netflix.',
    version: '0.1.0',
    minimum_chrome_version: '111',
    permissions: ['storage'],
    host_permissions: [
      'https://www.netflix.com/*',
      'https://*.nflxvideo.net/*',
      'https://*.nflxso.net/*',
    ],
  },
});
