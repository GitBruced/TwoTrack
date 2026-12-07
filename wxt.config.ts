import { defineConfig } from 'wxt';

// Public half of the signing key at %LOCALAPPDATA%\TwoTrack\signing\twotrack.pem
// (design: docs/distribution.md). Pinning it here gives "load unpacked" and a
// self-signed CRX the same extension ID, so chrome.storage survives switching.
// Rotating the key changes the ID.
const EXTENSION_KEY =
  'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEArQUC+OAOvT3v7NLCep924Hx9DWkKUDTU2vdxCKx0tbpu+WCvF/+3zvDENIlBNGjcSCzrJyV7EZYF6NsPoggfkKh0KlN6spFq2W2k2qveOg8+U+D3zUs5n6M7ujXj4ASKElzYpDWJM1wAzR6UnYarq1r+gYoGv3msDwY085aoebfnGLDDP3Z82A90RbouP9TSgrkGjNmvvE3SOSSdcDuYwE1boxG1/8ZzGhsjVuD8EnsYNMrDqHE5RvLLHnR7tz4xzlMVob1lqBVwj7ww4YfYTQflQhIDSD9I34ZT+qBRbjstOUxNd7PNPnraeSOa1JPCU6pxW4H+/hWMQynUZbjImQIDAQAB';

// Set only by `pnpm crx:release` (scripts/crx.mjs): where the self-hosted
// channel looks for update.xml. Left unset for store and dev builds.
const UPDATE_URL = process.env.TT_UPDATE_URL;

export default defineConfig({
  outDir: '.output',
  manifest: {
    key: EXTENSION_KEY,
    ...(UPDATE_URL ? { update_url: UPDATE_URL } : {}),
    name: 'TwoTrack',
    description: '同時顯示兩軌字幕（雙軌自繪）— Dual subtitles for Netflix.',
    minimum_chrome_version: '111',
    permissions: ['storage'],
    host_permissions: [
      'https://www.netflix.com/*',
      'https://*.nflxvideo.net/*',
      'https://*.nflxso.net/*',
    ],
  },
});
