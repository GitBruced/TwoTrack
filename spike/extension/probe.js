"use strict";
(() => {
  // spike/src/probe-core.ts
  var FORMAT_PRIORITY = ["webvtt-lssdh-ios8", "dfxp-ls-sdh", "imsc1.1", "simplesdh"];
  var asString = (v) => typeof v === "string" ? v : v == null ? "" : String(v);
  function roleOf(track) {
    if (track["isForcedNarrative"] === true) return "forced";
    const raw = asString(track["rawTrackType"] ?? track["trackType"]).toLowerCase();
    if (raw.includes("closedcaption") || raw.includes("sdh")) return "sdh";
    if (raw.includes("subtitle")) return "subtitles";
    return "unknown";
  }
  function normalizeTracks(list) {
    const out = [];
    for (const track of list) {
      if (!track || typeof track !== "object") continue;
      if (track["isNoneTrack"] === true) continue;
      const trackId = asString(track["trackId"]);
      if (!trackId) continue;
      const downloadables = track["ttDownloadables"] ?? track["downloadables"];
      out.push({
        trackId,
        bcp47: asString(track["bcp47"] ?? track["language"]),
        label: asString(track["displayName"] ?? track["languageDescription"] ?? track["language"]),
        role: roleOf(track),
        profiles: downloadables && typeof downloadables === "object" ? Object.keys(downloadables) : [],
        isNone: false
      });
    }
    return out;
  }
  function embeddedUrl(track, preferred = FORMAT_PRIORITY) {
    const downloadables = track["ttDownloadables"] ?? track["downloadables"];
    if (!downloadables || typeof downloadables !== "object") return null;
    for (const profile of preferred) {
      const entry = downloadables[profile];
      if (!entry || typeof entry !== "object") continue;
      const d = entry;
      const urls = d["downloadUrls"] ? Object.values(d["downloadUrls"]) : Array.isArray(d["urls"]) ? d["urls"].map((u) => typeof u === "string" ? u : u?.url) : [];
      const url = urls.find((u) => typeof u === "string" && u.length > 0);
      if (url) return { url, profile };
    }
    return null;
  }
  function clockDelta(samples) {
    const deltas = samples.filter((s) => Number.isFinite(s.playerMs) && Number.isFinite(s.videoSec)).map((s) => s.playerMs - s.videoSec * 1e3).sort((a, b) => a - b);
    if (deltas.length === 0) return { medianMs: null, spreadMs: null, n: 0 };
    const median = deltas[Math.floor(deltas.length / 2)];
    const spread = Math.max(...deltas.map((d) => Math.abs(d - median)));
    return { medianMs: Math.round(median), spreadMs: Math.round(spread), n: deltas.length };
  }
  function describeMissingUrl(meta) {
    if (!meta) return "no track selected";
    if (meta.profiles.length === 0) return "track object carries no downloadables (expect strategy C+D)";
    return `downloadables present (${meta.profiles.join(",")}) but no usable url`;
  }

  // spike/src/net.ts
  function sameWindow(event) {
    return event.source === window || event.source === null;
  }
  var pending = /* @__PURE__ */ new Map();
  var seq = 0;
  var bridgeState = "unknown";
  function hasBridge(timeoutMs = 800) {
    if (bridgeState === "yes") return Promise.resolve(true);
    return new Promise((resolve) => {
      let settled = false;
      const finish = (value) => {
        if (settled) return;
        settled = true;
        window.removeEventListener("message", onPong);
        if (value) bridgeState = "yes";
        resolve(value);
      };
      const onPong = (event) => {
        if (sameWindow(event) && event.data?.["__tt"] === "pong") finish(true);
      };
      window.addEventListener("message", onPong);
      window.postMessage({ __tt: "ping" }, location.origin);
      window.setTimeout(() => finish(false), timeoutMs);
    });
  }
  function bridgeFetch(url, timeoutMs = 15e3) {
    const id = `tt${++seq}`;
    return new Promise((resolve) => {
      const timer = window.setTimeout(() => {
        pending.delete(id);
        resolve(null);
      }, timeoutMs);
      pending.set(id, (msg) => {
        window.clearTimeout(timer);
        const status = typeof msg["status"] === "number" ? msg["status"] : null;
        const result = {
          ok: msg["ok"] === true,
          status,
          text: typeof msg["text"] === "string" ? msg["text"] : "",
          via: "extension"
        };
        if (typeof msg["contentType"] === "string" && msg["contentType"]) result.contentType = msg["contentType"];
        if (typeof msg["error"] === "string" && msg["error"]) result.error = msg["error"];
        resolve(result);
      });
      window.postMessage({ __tt: "fetch", id, url }, location.origin);
    });
  }
  var listenerInstalled = false;
  function installListener() {
    if (listenerInstalled) return;
    listenerInstalled = true;
    window.addEventListener("message", (event) => {
      if (!sameWindow(event)) return;
      const data = event.data;
      if (!data || data["__tt"] !== "fetch-result") return;
      const id = String(data["id"] ?? "");
      const cb = pending.get(id);
      if (!cb) return;
      pending.delete(id);
      cb(data);
    });
  }
  async function fetchSubtitleText(url) {
    installListener();
    if (await hasBridge()) {
      const viaExtension = await bridgeFetch(url);
      if (viaExtension?.ok) return viaExtension;
      if (viaExtension && !viaExtension.ok) {
        const fallback = await pageFetch(url);
        return fallback.ok ? fallback : viaExtension;
      }
    }
    return pageFetch(url);
  }
  async function pageFetch(url) {
    try {
      const response = await fetch(url, { credentials: "include" });
      const text = await response.text();
      const result = { ok: response.ok, status: response.status, text, via: "page" };
      const contentType = response.headers.get("content-type");
      if (contentType) result.contentType = contentType;
      if (!response.ok) result.error = `HTTP ${response.status}`;
      return result;
    } catch (err) {
      return { ok: false, status: null, text: "", via: "page", error: String(err) };
    }
  }

  // spike/src/ttml.ts
  var DEFAULT_END_S = 10;
  var BR = "";
  var LOCAL = /^[^:]*:/;
  function localName(el) {
    const raw = (el.localName ?? el.nodeName ?? "").toLowerCase();
    return raw.replace(LOCAL, "");
  }
  function attr(el, name) {
    const direct = el.getAttribute(name);
    if (direct !== null) return direct;
    for (const a of Array.from(el.attributes)) {
      if (a.name === name || a.localName === name) return a.value;
    }
    return null;
  }
  function parseClockValue(raw, ctx) {
    if (raw == null) return null;
    const v = raw.trim();
    if (!v) return null;
    const ticks = /^(\d+(?:\.\d+)?)t$/.exec(v);
    if (ticks) return Number(ticks[1]) / ctx.tickRate;
    const offset = /^(\d+(?:\.\d+)?)(h|m|s|ms)$/.exec(v);
    if (offset) {
      const n = Number(offset[1]);
      switch (offset[2]) {
        case "h":
          return n * 3600;
        case "m":
          return n * 60;
        case "ms":
          return n / 1e3;
        default:
          return n;
      }
    }
    const frames = /^(\d+):(\d{1,2}):(\d{1,2}):(\d{1,3})$/.exec(v);
    if (frames) {
      const h = Number(frames[1]);
      const mi = Number(frames[2]);
      const s = Number(frames[3]);
      const f = Number(frames[4]);
      return h * 3600 + mi * 60 + s + f / ctx.frameRate * ctx.frameRateMultiplier;
    }
    const clock = /^(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?$/.exec(v);
    if (clock) {
      const h = clock[1] ? Number(clock[1]) : 0;
      const frac = clock[4] ? Number(`0.${clock[4].padEnd(3, "0")}`) : 0;
      return h * 3600 + Number(clock[2]) * 60 + Number(clock[3]) + frac;
    }
    if (/^\d+(?:\.\d+)?$/.test(v)) return Number(v);
    return null;
  }
  function parseTimingContext(root) {
    const tickRate = Number(attr(root, "tickRate") ?? "") || 1e7;
    const frameRate = Number(attr(root, "frameRate") ?? "") || 25;
    const parts = (attr(root, "frameRateMultiplier") ?? "").trim().split(/\s+/).map(Number);
    const frameRateMultiplier = parts.length === 2 && parts[0] && parts[1] ? parts[0] / parts[1] : 1;
    return { tickRate, frameRate, frameRateMultiplier };
  }
  function textOf(el) {
    const parts = [];
    let image;
    const walk = (node) => {
      if (node.nodeType === 3) {
        parts.push(node.nodeValue ?? "");
        return;
      }
      if (node.nodeType !== 1) return;
      const e = node;
      const name = localName(e);
      if (name === "br") {
        parts.push(BR);
        return;
      }
      if (name === "image") {
        const src = (attr(e, "src") ?? e.textContent ?? "").trim();
        if (src) image = src;
        return;
      }
      if (name === "metadata" || name === "rt" || name === "rp") return;
      for (const child of Array.from(e.childNodes)) walk(child);
    };
    walk(el);
    const text = parts.join("").replace(/[ \t\r\n\f\v]+/g, " ").split(BR).map((line) => line.trim()).filter(Boolean).join("\n");
    return image ? { text, image } : { text };
  }
  function parseTTML(xml) {
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    const root = doc.documentElement;
    if (!root || localName(root) !== "tt") return [];
    if (doc.getElementsByTagName("parsererror").length > 0) return [];
    const ctx = parseTimingContext(root);
    const drafts = [];
    const visit = (el, base) => {
      const name = localName(el);
      if (name === "head" || name === "styling" || name === "layout" || name === "metadata") return;
      if (name === "p") {
        const begin = parseClockValue(attr(el, "begin"), ctx);
        const endAttr = parseClockValue(attr(el, "end"), ctx);
        const dur = parseClockValue(attr(el, "dur"), ctx);
        if (begin === null) return;
        const start = base + begin;
        const explicitEnd = endAttr !== null ? base + endAttr : dur !== null ? start + dur : null;
        const { text, image } = textOf(el);
        if (!text && !image) return;
        drafts.push({
          start,
          end: explicitEnd ?? start + DEFAULT_END_S,
          text,
          ...image ? { image } : {},
          inferredEnd: explicitEnd === null
        });
        return;
      }
      const own = parseClockValue(attr(el, "begin"), ctx);
      const next = own !== null ? base + own : base;
      for (const child of Array.from(el.children)) visit(child, next);
    };
    const body = Array.from(root.getElementsByTagNameNS("*", "body"))[0] ?? null;
    if (body) visit(body, 0);
    else for (const child of Array.from(root.children)) visit(child, 0);
    return finalize(drafts);
  }
  function finalize(drafts) {
    const sorted = drafts.filter((c) => Number.isFinite(c.start) && c.end > c.start).sort((a, b) => a.start - b.start || a.end - b.end);
    for (let i = 0; i < sorted.length; i++) {
      const cur = sorted[i];
      if (!cur || !cur.inferredEnd) continue;
      const next = sorted[i + 1];
      if (next && next.start > cur.start && next.start < cur.end) cur.end = next.start;
    }
    const seen = /* @__PURE__ */ new Set();
    const out = [];
    for (const c of sorted) {
      const key = `${c.start}|${c.end}|${c.text}|${c.image ?? ""}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const cue = { start: c.start, end: c.end, text: c.text };
      if (c.image) cue.image = c.image;
      out.push(cue);
    }
    return out;
  }

  // spike/src/vtt.ts
  function parseVttTime(raw) {
    const m = /^(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?$/.exec(raw.trim());
    if (!m) return null;
    const h = m[1] ? Number(m[1]) : 0;
    const frac = m[4] ? Number(`0.${m[4].padEnd(3, "0")}`) : 0;
    return h * 3600 + Number(m[2]) * 60 + Number(m[3]) + frac;
  }
  var TAG_RULES = [
    [/<c(?:\.[^>]*)?>/g, ""],
    [/<\/c>/g, ""],
    [/<v(?:\s[^>]*)?>/g, ""],
    [/<\/v>/g, ""],
    [/<\d{2}:\d{2}(?::\d{2})?\.\d{3}>/g, ""],
    [/<\/?(?:b|i|u|lang)(?:\s[^>]*)?>/g, ""]
  ];
  function cleanCueText(raw) {
    let text = raw;
    for (const [re, replacement] of TAG_RULES) text = text.replace(re, replacement);
    text = text.replace(/<ruby>([\s\S]*?)<\/ruby>/g, (_m, inner) => inner.replace(/<rt>[\s\S]*?<\/rt>/g, "").replace(/<[^>]+>/g, ""));
    text = text.replace(/<[^>]+>/g, "");
    return text.split("\n").map((line) => line.trim()).filter(Boolean).join("\n");
  }
  function parseVTT(input) {
    const text = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
    const blocks = text.split(/\n{2,}/);
    const drafts = [];
    for (const block of blocks) {
      const lines = block.split("\n").filter((l) => l.trim().length > 0);
      const first = lines[0];
      if (!first) continue;
      if (/^(WEBVTT|NOTE|STYLE|REGION)(\s|$)/.test(first)) {
        continue;
      }
      const timingIndex = lines.findIndex((l) => l.includes("-->"));
      if (timingIndex < 0) continue;
      const timing = /^(\S+)\s*-->\s*(\S+)/.exec(lines[timingIndex] ?? "");
      if (!timing) continue;
      const start = parseVttTime(timing[1] ?? "");
      const end = parseVttTime(timing[2] ?? "");
      if (start === null || end === null) continue;
      const body = cleanCueText(lines.slice(timingIndex + 1).join("\n"));
      if (!body) continue;
      drafts.push({ start, end, text: body, inferredEnd: false });
    }
    return finalize(drafts);
  }

  // spike/src/parse.ts
  function parseSubtitle(profile, text) {
    const isVtt = /webvtt|vtt/i.test(profile) || text.trimStart().startsWith("WEBVTT");
    return isVtt ? parseVTT(text) : parseTTML(text);
  }

  // spike/src/walk.ts
  var MAX_DEPTH = 16;
  var MAX_NODES = 5e5;
  function isUrlEntry(o) {
    if (!o || typeof o !== "object") return false;
    const e = o;
    return typeof e.trackId === "string" && Array.isArray(e.urls) && e.urls.length > 0 && typeof e.urls[0]?.url === "string";
  }
  function findUrlContainer(root, limits = { depth: MAX_DEPTH, nodes: MAX_NODES }) {
    const seen = /* @__PURE__ */ new WeakSet();
    let visited = 0;
    let found = null;
    const walk = (node, depth) => {
      if (found || node === null || typeof node !== "object" || depth > limits.depth) return;
      const obj = node;
      if (seen.has(obj)) return;
      seen.add(obj);
      if (++visited > limits.nodes) return;
      if (Array.isArray(node)) {
        if (node.some(isUrlEntry)) {
          found = node;
          return;
        }
      }
      let keys;
      try {
        keys = Object.getOwnPropertyNames(obj);
      } catch {
        return;
      }
      for (const key of keys) {
        if (key === "__proto__") continue;
        let value;
        try {
          value = obj[key];
        } catch {
          continue;
        }
        if (value !== null && typeof value === "object") walk(value, depth + 1);
      }
    };
    walk(root, 0);
    return found;
  }
  function readUrl(container, trackId, preferredProfile) {
    if (!container) return null;
    let fallback = null;
    for (const entry of container) {
      if (!isUrlEntry(entry) || entry.trackId !== trackId) continue;
      const url = entry.urls[0]?.url;
      if (!url) continue;
      const resolved = { url, profile: entry.profile };
      if (!preferredProfile || entry.profile === preferredProfile) return resolved;
      fallback ??= resolved;
    }
    return fallback;
  }

  // spike/src/resolve.ts
  async function resolveTrackUrl(meta, raw, env, opts = {}) {
    const started = env.now();
    const preferred = env.preferredProfiles ?? FORMAT_PRIORITY;
    if (raw && typeof raw === "object") {
      const embedded = embeddedUrl(raw, preferred);
      if (embedded) return { ...embedded, via: "A", elapsedMs: Math.round(env.now() - started) };
    }
    const read = () => readUrl(findUrlContainer(env.getGraphRoot()), meta.trackId, preferred[0] ?? null);
    const cached = read();
    if (cached) return { ...cached, via: "C+D", elapsedMs: Math.round(env.now() - started) };
    if (!opts.allowSwitch || !env.setTimedTextTrack || raw === void 0 || raw === null) return null;
    const pollMs = opts.pollMs ?? 100;
    const timeoutMs = opts.timeoutMs ?? 3e3;
    const deadline = started + timeoutMs;
    env.setTimedTextTrack(raw);
    try {
      while (env.now() < deadline) {
        await env.sleep(pollMs);
        const found = read();
        if (found) return { ...found, via: "C+D", elapsedMs: Math.round(env.now() - started) };
      }
      return null;
    } finally {
      if (opts.previousTrack !== void 0) env.setTimedTextTrack(opts.previousTrack);
    }
  }

  // spike/src/probe-entry.ts
  var VERSION = "0.3.1";
  var PANEL_ID = "twotrack-m0-panel";
  window.__twotrackProbe = { version: VERSION, at: location.pathname, at_time: Date.now() };
  var checks = /* @__PURE__ */ new Map();
  var notes = [];
  var harvests = [];
  var fetches = [];
  var clockSamples = [];
  var panel = null;
  var marker = null;
  var movieId = "";
  var movieSwitches = 0;
  var booted = false;
  var booting = false;
  var refreshing = false;
  var refreshTimer = 0;
  var scan = { trackCount: -1, clockDone: false, clockRunning: false, movieId: "" };
  function nf() {
    return window.netflix;
  }
  function videoPlayerApi() {
    return nf()?.appContext?.state?.playerApp?.getAPI?.()?.videoPlayer ?? null;
  }
  function currentPlayer() {
    const vp = videoPlayerApi();
    if (!vp) return null;
    let ids = [];
    try {
      ids = vp.getAllPlayerSessionIds?.() ?? [];
    } catch {
      return null;
    }
    const watch = ids.filter((id2) => /watch/i.test(String(id2)));
    const id = watch[watch.length - 1] ?? ids[ids.length - 1];
    if (!id) return null;
    try {
      return vp.getVideoPlayerBySessionId?.(id) ?? null;
    } catch {
      return null;
    }
  }
  function graphRoot(p) {
    return nf()?.player?.MediaSession?.lastPlayingPlayer ?? p;
  }
  function videoEl() {
    return document.querySelector("video");
  }
  var sleep = (ms) => new Promise((r) => window.setTimeout(r, ms));
  async function waitForPlayer(timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const p = currentPlayer();
      if (p && p.getTimedTextTrackList) return p;
      await sleep(250);
    }
    return null;
  }
  function setCheck(id, label, status, detail) {
    checks.set(id, { id, label, status, detail });
    renderPanel();
  }
  function safeMovieId(p) {
    try {
      return String(p?.getMovieId?.() ?? "");
    } catch {
      return "";
    }
  }
  function collectSession(p) {
    const id = safeMovieId(p);
    movieId = id;
    const api = {
      list: typeof p.getTimedTextTrackList === "function",
      setTrack: typeof p.setTimedTextTrack === "function",
      getTrack: typeof p.getTimedTextTrack === "function",
      time: typeof p.getCurrentTime === "function",
      audio: typeof p.getAudioTrackList === "function"
    };
    setCheck(
      "S1",
      "player API + movieId",
      id ? "pass" : "fail",
      id ? `movieId=${id} api=${JSON.stringify(api)}` : `player found but getMovieId() empty api=${JSON.stringify(api)}`
    );
  }
  function collectTracks(p) {
    let raw = [];
    try {
      raw = p.getTimedTextTrackList?.() ?? [];
    } catch {
      raw = [];
    }
    const tracks = normalizeTracks(raw);
    const withEmbedded = tracks.filter((t) => {
      const r = raw.find((x) => x?.["trackId"] === t.trackId);
      return r ? embeddedUrl(r) !== null : false;
    });
    setCheck(
      "S2",
      "track list",
      tracks.length > 0 ? "pass" : "todo",
      tracks.length ? `${tracks.length} tracks \u2014 ` + tracks.slice(0, 8).map((t) => `${t.bcp47}/${t.role}`).join(", ") : "\u7B49\u5F85 track list \u8F09\u5165\u2026"
    );
    setCheck(
      "S3",
      "strategy A: url on track object",
      withEmbedded.length > 0 ? "pass" : "skip",
      withEmbedded.length ? `${withEmbedded.length}/${tracks.length} tracks carry a url (${withEmbedded[0]?.profiles.join(",")})` : tracks.length ? "no downloadables on track objects \u2192 strategy C+D needed" : "\u7B49\u5F85 track list\u2026"
    );
    let audio = [];
    try {
      audio = p.getAudioTrackList?.() ?? [];
    } catch {
      audio = [];
    }
    const audioLangs = audio.map((a) => a?.bcp47 ?? a?.language).filter(Boolean);
    setCheck("S10", "audio track language", audioLangs.length ? "pass" : "skip", audioLangs.join(", ") || "getAudioTrackList() not usable");
    return tracks;
  }
  async function collectClock(p) {
    const v = videoEl();
    if (!v) return;
    clockSamples.length = 0;
    for (let i = 0; i < 5; i++) {
      let playerMs = Number.NaN;
      try {
        playerMs = Number(p.getCurrentTime?.());
      } catch {
        playerMs = Number.NaN;
      }
      clockSamples.push({ playerMs, videoSec: v.currentTime });
      await sleep(100);
    }
    const delta = clockDelta(clockSamples);
    const ok = delta.medianMs !== null && Math.abs(delta.medianMs) <= 250;
    setCheck(
      "S7",
      "player clock vs video.currentTime",
      ok ? "pass" : "fail",
      delta.medianMs === null ? "no samples" : `median=${delta.medianMs}ms spread=${delta.spreadMs}ms n=${delta.n}\uFF08player clock \u91CF\u5316\u7D04 250ms\uFF1Boverlay \u7528 video.currentTime\uFF09`
    );
  }
  function selectedTrackId(which) {
    const el = document.getElementById(`tt-${which}-track`);
    return el?.value ?? "";
  }
  async function harvestAndFetch() {
    harvests.length = 0;
    fetches.length = 0;
    const p = currentPlayer();
    if (!p) {
      notes.push("harvest: no player");
      renderPanel();
      return;
    }
    const raw = (() => {
      try {
        return p.getTimedTextTrackList?.() ?? [];
      } catch {
        return [];
      }
    })();
    const tracks = normalizeTracks(raw);
    const previous = (() => {
      try {
        return p.getTimedTextTrack?.();
      } catch {
        return void 0;
      }
    })();
    for (const which of ["top", "bottom"]) {
      const trackId = selectedTrackId(which);
      const meta = tracks.find((t) => t.trackId === trackId);
      if (!trackId || !meta) {
        notes.push(`harvest ${which}: no track selected`);
        continue;
      }
      const started = performance.now();
      let resolved = null;
      try {
        resolved = await resolveTrackUrl(
          meta,
          raw.find((r) => r?.["trackId"] === trackId),
          {
            now: () => performance.now(),
            sleep,
            getGraphRoot: () => graphRoot(p),
            setTimedTextTrack: (t) => p.setTimedTextTrack?.(t)
          },
          { allowSwitch: true, previousTrack: previous, pollMs: 100, timeoutMs: 3e3 }
        );
      } catch (err) {
        notes.push(`harvest ${which}: threw ${String(err)}`);
      }
      const log = {
        trackId,
        via: resolved?.via ?? null,
        profile: resolved?.profile ?? null,
        elapsedMs: resolved?.elapsedMs ?? Math.round(performance.now() - started)
      };
      if (resolved) {
        log.url = resolved.url;
        const fetched2 = await fetchSubtitleText(resolved.url);
        if (fetched2.ok && fetched2.text) {
          const cues = parseSubtitle(resolved.profile, fetched2.text);
          fetches.push({
            trackId,
            status: fetched2.status,
            bytes: fetched2.text.length,
            cues: cues.length,
            imageCues: cues.filter((c) => c.image).length,
            firstLines: cues.slice(0, 3).map((c) => `${c.start.toFixed(2)}-${c.end.toFixed(2)} ${c.text.replace(/\n/g, " / ") || "[image]"}`),
            via: fetched2.via,
            contentType: fetched2.contentType ?? ""
          });
        } else {
          fetches.push({
            trackId,
            status: fetched2.status,
            bytes: 0,
            cues: 0,
            imageCues: 0,
            firstLines: [],
            via: fetched2.via,
            error: fetched2.error ?? `HTTP ${fetched2.status ?? "?"}`
          });
        }
      } else {
        log.error = describeMissingUrl(meta);
      }
      harvests.push(log);
    }
    const okHarvest = harvests.some((h) => h.url);
    setCheck(
      "S4",
      "resolve url (C+D switch)",
      okHarvest ? "pass" : "fail",
      harvests.length ? harvests.map((h) => `${h.trackId}:${h.via ?? "none"} ${h.elapsedMs ?? "-"}ms${h.error ? ` (${h.error})` : ""}`).join(" | ") : "\u672A\u9078\u64C7\u8ECC\u9053\uFF08\u9078\u55AE\u662F\u5426\u5DF2\u8F09\u5165\uFF1F\uFF09"
    );
    const fetched = fetches.filter((f) => f.status === 200);
    setCheck(
      "S5",
      "fetch url after switching back",
      fetched.length > 0 ? "pass" : "fail",
      fetches.length ? fetches.map((f) => `${f.trackId}:${f.status ?? "ERR"} ${f.bytes}B via=${f.via ?? "-"}${f.error ? ` (${f.error})` : ""}`).join(" | ") : "\u6C92\u6709\u53EF fetch \u7684 URL"
    );
    const withCues = fetches.filter((f) => f.cues > 0);
    setCheck(
      "S6",
      "parse content",
      withCues.length > 0 ? "pass" : "fail",
      withCues.length ? withCues.map((f) => `${f.trackId}: ${f.cues} cues, images=${f.imageCues}, \u300C${f.firstLines[0] ?? ""}\u300D`).join(" | ") : "no cue parsed"
    );
    renderPanel();
  }
  function describeEl(el) {
    const cls = typeof el.className === "string" && el.className.trim() ? `.${el.className.trim().split(/\s+/).slice(0, 2).join(".")}` : "";
    return `<${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${cls}>`;
  }
  function toggleMarker() {
    if (marker) {
      marker.remove();
      marker = null;
      renderPanel();
      return;
    }
    const v = videoEl();
    const container = document.querySelector('[data-uia="video-canvas"]') ?? document.querySelector(".watch-video--player-view") ?? v?.parentElement ?? null;
    if (!v || !container) {
      setCheck("S8", "overlay inside player container", "skip", "no video/container found");
      return;
    }
    const computed = getComputedStyle(container);
    if (computed.position === "static") container.style.position = "relative";
    marker = document.createElement("div");
    marker.textContent = "TWOTRACK OVERLAY \u6A19\u8A18";
    marker.style.cssText = "position:absolute;left:50%;top:18%;transform:translateX(-50%);padding:6px 10px;background:rgba(0,0,0,.75);color:#80ff9f;font:600 16px/1.2 sans-serif;border:2px solid #80ff9f;border-radius:6px;pointer-events:none;z-index:2147483000;";
    container.appendChild(marker);
    setCheck("S8", "overlay inside player container", "todo", `marker in ${describeEl(container)} \u2014 \u8ACB\u6309\u5168\u87A2\u5E55\u5F8C\u56DE\u5831`);
    renderPanel();
  }
  function reportMarker(visible) {
    setCheck(
      "S8",
      "overlay inside player container",
      visible ? "pass" : "fail",
      visible ? "fullscreen \u4E0B\u6A19\u8A18\u53EF\u898B" : "fullscreen \u4E0B\u6A19\u8A18\u4E0D\u53EF\u898B \u2192 \u9700\u6539\u639B\u8F09\u9EDE"
    );
  }
  async function refresh(p) {
    if (refreshing) return;
    refreshing = true;
    try {
      const id = safeMovieId(p);
      if (id && scan.movieId && id !== scan.movieId) {
        movieSwitches++;
        notes.push(`movieId ${scan.movieId} \u2192 ${id}\uFF08S9\uFF1AM1 \u5FC5\u9808\u5728\u6B64\u6E05\u7A7A overlay \u8207\u5FEB\u53D6\u9598\u9580\uFF09`);
        scan.trackCount = -1;
        scan.clockDone = false;
        setCheck("S9", "movie id change detected", "pass", `${movieSwitches} \u6B21\uFF0C\u6700\u65B0=${id}`);
        collectSession(p);
      }
      if (id) {
        scan.movieId = id;
        movieId = id;
      }
      let raw = [];
      try {
        raw = p.getTimedTextTrackList?.() ?? [];
      } catch {
        raw = [];
      }
      if (raw.length !== scan.trackCount) {
        scan.trackCount = raw.length;
        if (raw.length > 0) {
          collectTracks(p);
          fillTrackSelects(normalizeTracks(raw));
        } else {
          setCheck("S2", "track list", "todo", "player \u5DF2\u5C31\u7DD2\uFF0C\u7B49\u5F85 track list \u8F09\u5165\u2026");
        }
      }
      if (!scan.clockDone && !scan.clockRunning && videoEl()) {
        scan.clockRunning = true;
        try {
          await collectClock(p);
        } finally {
          scan.clockDone = true;
          scan.clockRunning = false;
        }
      }
    } finally {
      refreshing = false;
      updateStatusLine();
    }
  }
  function rescan() {
    scan.trackCount = -1;
    scan.clockDone = false;
    notes.push("\u624B\u52D5\u91CD\u65B0\u6383\u63CF");
    const p = currentPlayer();
    if (p) void refresh(p);
    renderPanel();
  }
  function buildPanel() {
    if (panel) return;
    const el = document.createElement("div");
    el.id = PANEL_ID;
    el.style.cssText = "position:fixed;left:12px;bottom:12px;width:400px;max-height:62vh;overflow:auto;z-index:2147483647;background:rgba(8,8,8,.94);color:#ddd;font:12px/1.45 ui-monospace,Consolas,monospace;border:1px solid #555;border-radius:8px;padding:10px;";
    el.addEventListener("keydown", (e) => e.stopPropagation());
    el.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
      <strong style="color:#80ff9f">TwoTrack M0 probe v${VERSION}</strong>
      <button data-act="rescan" style="background:#222;color:#9f9;border:1px solid #444;border-radius:4px;padding:2px 6px;font:inherit;cursor:pointer">\u91CD\u65B0\u6383\u63CF</button>
    </div>
    <div id="tt-status" style="color:#888;margin-bottom:6px">tracks: - \xB7 video: no</div>
    <div id="tt-checks"></div>
    <div style="margin:8px 0;border-top:1px solid #333;padding-top:8px">
      <div style="margin-bottom:4px">\u4E3B\u8ECC <select id="tt-top-track" style="max-width:100%"></select></div>
      <div style="margin-bottom:6px">\u526F\u8ECC <select id="tt-bottom-track" style="max-width:100%"></select></div>
      <button data-act="harvest">S4\u2013S6 \u6293\u5169\u8ECC URL \u4E26\u9A57\u8B49</button>
      <button data-act="marker">S8 \u6A19\u8A18 overlay</button>
      <button data-act="seen-ok">\u770B\u5F97\u5230</button>
      <button data-act="seen-bad">\u770B\u4E0D\u5230</button>
    </div>
    <div style="border-top:1px solid #333;padding-top:8px">
      <button data-act="export">\u532F\u51FA JSON</button>
      <button data-act="copy">\u8907\u88FD</button>
      <textarea id="tt-report" spellcheck="false" style="width:100%;height:90px;margin-top:6px;background:#111;color:#9f9;border:1px solid #333;font:11px monospace;display:none"></textarea>
    </div>
    <div id="tt-notes" style="margin-top:6px;color:#888;white-space:pre-wrap"></div>`;
    el.addEventListener("click", (e) => {
      const button = e.target.closest("button");
      if (!button) return;
      const act = button.dataset["act"];
      if (act === "rescan") rescan();
      if (act === "harvest") void harvestAndFetch();
      if (act === "marker") toggleMarker();
      if (act === "seen-ok") reportMarker(true);
      if (act === "seen-bad") reportMarker(false);
      if (act === "export") exportReport(false);
      if (act === "copy") exportReport(true);
    });
    document.documentElement.appendChild(el);
    panel = el;
  }
  function fillTrackSelects(tracks) {
    for (const which of ["top", "bottom"]) {
      const select = document.getElementById(`tt-${which}-track`);
      if (!select) continue;
      const current = select.value;
      select.innerHTML = "";
      for (const t of tracks) {
        const option = document.createElement("option");
        option.value = t.trackId;
        option.textContent = `${t.bcp47} \xB7 ${t.label} (${t.role})`;
        select.appendChild(option);
      }
      const keep = current && tracks.some((t) => t.trackId === current) ? current : "";
      const preferred = which === "top" ? "ja" : "zh";
      select.value = keep || tracks.find((t) => t.bcp47.startsWith(preferred))?.trackId || tracks[0]?.trackId || "";
    }
  }
  function updateStatusLine() {
    const el = panel?.querySelector("#tt-status");
    if (!el) return;
    const active = (() => {
      try {
        return currentPlayer()?.getTimedTextTrack?.()?.bcp47 ?? "-";
      } catch {
        return "-";
      }
    })();
    el.textContent = `tracks: ${scan.trackCount < 0 ? "-" : scan.trackCount} \xB7 active: ${active} \xB7 video: ${videoEl() ? "yes" : "no"} \xB7 movie: ${movieId || "-"}`;
  }
  function renderPanel() {
    if (!panel) return;
    const list = panel.querySelector("#tt-checks");
    if (list) {
      const icon = { pass: "\u2705", fail: "\u274C", skip: "\u23ED", todo: "\u2B1C" };
      list.innerHTML = [...checks.values()].map((c) => `<div style="margin:2px 0">${icon[c.status]} <b>${c.id}</b> ${c.label}<br><span style="color:#9a9a9a">${escapeHtml(c.detail)}</span></div>`).join("");
    }
    const notesEl = panel.querySelector("#tt-notes");
    if (notesEl) notesEl.textContent = notes.slice(-6).join("\n");
  }
  function escapeHtml(value) {
    return value.replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch] ?? ch);
  }
  function buildReport() {
    return {
      tool: "twotrack-m0-probe",
      version: VERSION,
      exportedAt: (/* @__PURE__ */ new Date()).toISOString(),
      href: location.href,
      userAgent: navigator.userAgent,
      movieId,
      movieSwitches,
      activeTrack: (() => {
        try {
          const t = currentPlayer()?.getTimedTextTrack?.();
          return t ? { trackId: t.trackId, bcp47: t.bcp47, displayName: t.displayName } : null;
        } catch {
          return null;
        }
      })(),
      checks: [...checks.values()],
      tracks: normalizeTracks((() => {
        try {
          return currentPlayer()?.getTimedTextTrackList?.() ?? [];
        } catch {
          return [];
        }
      })()),
      clockSamples,
      clockDelta: clockDelta(clockSamples),
      harvests,
      fetches,
      notes
    };
  }
  function exportReport(copyOnly) {
    const text = JSON.stringify(buildReport(), null, 2);
    const area = document.getElementById("tt-report");
    if (area) {
      area.style.display = "block";
      area.value = text;
      area.select();
    }
    if (copyOnly) {
      void navigator.clipboard?.writeText(text).catch(() => notes.push("clipboard write failed"));
    } else {
      const blob = new Blob([text], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `twotrack-m0-${movieId || "report"}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(a.href), 5e3);
    }
    console.log("[twotrack-m0] report", text);
  }
  async function boot() {
    if (booting || booted) return;
    if (!location.pathname.startsWith("/watch/")) return;
    booting = true;
    buildPanel();
    void hasBridge();
    setCheck("S0", "page", "pass", location.href);
    setCheck("S2", "track list", "todo", "\u7B49\u5F85\u64AD\u653E\u5668\u8207 track list\u2026");
    setCheck("S7", "player clock vs video.currentTime", "todo", "\u7B49\u5F85 <video> \u5143\u7D20\u2026");
    setCheck("S9", "movie id change detected", "todo", "\u63DB\u96C6\u5F8C\u6703\u81EA\u52D5\u8A18\u9304");
    const p = await waitForPlayer(9e4);
    if (!p) {
      setCheck("S1", "player API", "fail", "90s \u5167\u627E\u4E0D\u5230 videoPlayer\uFF08\u8ACB\u5148\u6309\u64AD\u653E\uFF09");
      booting = false;
      return;
    }
    booted = true;
    booting = false;
    collectSession(p);
    scan.movieId = safeMovieId(p);
    await refresh(p);
    if (!refreshTimer) {
      refreshTimer = window.setInterval(() => {
        const cur = currentPlayer();
        if (cur) void refresh(cur);
      }, 1200);
    }
    updateStatusLine();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => void boot(), { once: true });
  else void boot();
  window.setInterval(() => {
    if (!booted) void boot();
  }, 3e3);
})();
