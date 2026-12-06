"use strict";
(() => {
  // spike/src/background.ts
  var ALLOWED_HOST = /(^|\.)(nflxvideo\.net|nflxso\.net|netflix\.com)$/i;
  function allowed(raw) {
    if (typeof raw !== "string") return false;
    try {
      const url = new URL(raw);
      return url.protocol === "https:" && ALLOWED_HOST.test(url.hostname.toLowerCase());
    } catch {
      return false;
    }
  }
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || message["type"] !== "tt-fetch") return false;
    const url = message["url"];
    if (!allowed(url)) {
      sendResponse({ ok: false, status: null, error: "blocked url" });
      return true;
    }
    void (async () => {
      try {
        let response = await fetch(url, { credentials: "include" });
        if (!response.ok && (response.status === 403 || response.status === 416)) {
          response = await fetch(url, { credentials: "include", headers: { Range: "bytes=0-" } });
        }
        const text = await response.text();
        sendResponse({
          ok: response.ok,
          status: response.status,
          text,
          contentType: response.headers.get("content-type") ?? ""
        });
      } catch (err) {
        sendResponse({ ok: false, status: null, error: String(err) });
      }
    })();
    return true;
  });
})();
