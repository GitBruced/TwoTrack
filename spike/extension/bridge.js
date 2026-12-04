"use strict";
(() => {
  // spike/src/bridge.ts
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
  window.addEventListener("message", (event) => {
    if (event.source !== window && event.source !== null) return;
    const data = event.data;
    if (!data || typeof data !== "object") return;
    if (data["__tt"] === "ping") {
      window.postMessage({ __tt: "pong" }, location.origin);
      return;
    }
    if (data["__tt"] !== "fetch") return;
    const id = data["id"];
    if (!allowed(data["url"])) {
      window.postMessage({ __tt: "fetch-result", id, ok: false, error: "blocked url" }, location.origin);
      return;
    }
    chrome.runtime.sendMessage({ type: "tt-fetch", url: data["url"] }, (response) => {
      const lastError = chrome.runtime.lastError?.message;
      const payload = response ?? { ok: false, error: lastError ?? "no response from worker" };
      window.postMessage({ __tt: "fetch-result", id, ...payload }, location.origin);
    });
  });
})();
