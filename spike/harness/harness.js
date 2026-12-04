// spike/src/cues.ts
var CueIndex = class {
  cues;
  starts;
  prefixMaxEnd;
  constructor(cues) {
    this.cues = [...cues].sort((a, b) => a.start - b.start || a.end - b.end);
    this.starts = this.cues.map((c) => c.start);
    let max = Number.NEGATIVE_INFINITY;
    this.prefixMaxEnd = this.cues.map((c) => {
      max = Math.max(max, c.end);
      return max;
    });
  }
  get length() {
    return this.cues.length;
  }
  /** index of the last cue whose start <= t, or -1 */
  lastStartedAt(t) {
    let lo = 0;
    let hi = this.starts.length - 1;
    let ans = -1;
    while (lo <= hi) {
      const mid = lo + hi >> 1;
      if (this.starts[mid] <= t) {
        ans = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return ans;
  }
  find(t) {
    const out = [];
    let i = this.lastStartedAt(t);
    while (i >= 0 && this.prefixMaxEnd[i] > t) {
      const cue = this.cues[i];
      if (cue && cue.end > t) out.push(cue);
      i--;
    }
    return out.reverse();
  }
  /** true when at least one cue is active at `t` */
  has(t) {
    let i = this.lastStartedAt(t);
    while (i >= 0 && this.prefixMaxEnd[i] > t) {
      const cue = this.cues[i];
      if (cue && cue.end > t) return true;
      i--;
    }
    return false;
  }
};
function joinCues(cues, maxLines = 3) {
  const lines = [];
  for (const cue of cues) {
    for (const line of cue.text.split("\n")) {
      const trimmed = line.trim();
      if (trimmed && !lines.includes(trimmed)) lines.push(trimmed);
    }
  }
  return lines.slice(0, maxLines).join("\n");
}

// spike/src/overlay.ts
function createOverlay(container) {
  const computed = getComputedStyle(container);
  if (computed.position === "static") container.style.position = "relative";
  const host = document.createElement("div");
  host.setAttribute("data-tt-overlay", "");
  host.style.cssText = [
    "position:absolute",
    "left:0",
    "right:0",
    "bottom:var(--tt-bottom,8%)",
    "display:flex",
    "justify-content:center",
    "pointer-events:none",
    "z-index:2147483000"
  ].join(";");
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `
    <style>
      :host { all: initial; }
      .wrap { display:flex; flex-direction:column; align-items:center; gap:.35em; width:100%; }
      .row {
        max-width:82%; text-align:center; white-space:pre-wrap; line-height:1.25;
        color:#fff; font-family:inherit; font-weight:500;
        text-shadow:0 0 2px #000, 0 1px 3px #000;
        background:rgba(0,0,0,.55); border-radius:6px; padding:.1em .45em;
        box-sizing:border-box;
      }
      .row:empty { display:none; }
      .row.top    { font-size:calc(var(--tt-px, 720) * 1px * .032); }
      .row.bottom { font-size:calc(var(--tt-px, 720) * 1px * .026); opacity:.92; }
      .row.img { padding:0; background:transparent; }
      .row.img img { max-width:100%; display:block; }
    </style>
    <div class="wrap">
      <div class="row top" data-slot="top"></div>
      <div class="row bottom" data-slot="bottom"></div>
    </div>`;
  const slot = (name) => {
    const el = shadow.querySelector(`[data-slot="${name}"]`);
    if (!el) throw new Error(`overlay slot ${name} missing`);
    return el;
  };
  const topEl = slot("top");
  const bottomEl = slot("bottom");
  const setText = (el, value) => {
    if (el.textContent === value) return;
    el.textContent = value;
  };
  container.appendChild(host);
  return {
    root: host,
    update(top2, bottom2) {
      host.style.setProperty("--tt-px", String(Math.max(180, container.clientHeight || 720)));
      setText(topEl, top2);
      setText(bottomEl, bottom2);
    },
    destroy() {
      host.remove();
    }
  };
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

// spike/harness/player-stub.ts
var FIXTURES = {
  ja: { url: "fixtures/ja.vtt", profile: "webvtt-lssdh-ios8" },
  en: { url: "fixtures/en-ms.xml", profile: "imsc1.1" }
};
function installStub(mode2, video2) {
  const tracks = [
    { trackId: "T:ja", bcp47: "ja", displayName: "\u65E5\u672C\u8A9E", rawTrackType: "subtitles", ttDownloadables: {} },
    { trackId: "T:en", bcp47: "en", displayName: "English", rawTrackType: "subtitles", ttDownloadables: {} }
  ];
  if (mode2 === "A") {
    tracks[0]["ttDownloadables"] = { "webvtt-lssdh-ios8": { urls: [{ url: FIXTURES["ja"].url }] } };
    tracks[1]["ttDownloadables"] = { "imsc1.1": { urls: [{ url: FIXTURES["en"].url }] } };
  }
  const state2 = { mode: mode2, entries: [], tracks, activeTrackId: "T:ja", switches: 0 };
  if (mode2 === "C+D") state2.entries.push(entryFor("T:ja"));
  const graph = { graph: { tracks: state2.entries }, mo: { getMovieId: () => "80000001" } };
  const player2 = {
    getMovieId: () => "80000001",
    getTimedTextTrackList: () => tracks,
    getTimedTextTrack: () => tracks.find((t) => t["trackId"] === state2.activeTrackId),
    getAudioTrackList: () => [{ bcp47: "ja", displayName: "\u65E5\u672C\u8A9E" }],
    getCurrentTime: () => Math.round(video2.currentTime * 1e3) + 40,
    setTimedTextTrack: (raw) => {
      state2.switches++;
      const trackId = raw?.trackId;
      if (!trackId) return;
      state2.activeTrackId = trackId;
      if (mode2 !== "C+D") return;
      window.setTimeout(() => {
        if (!state2.entries.some((e) => e.trackId === trackId)) state2.entries.push(entryFor(trackId));
      }, 150);
    }
  };
  const api = {
    getAllPlayerSessionIds: () => ["watch-80000001"],
    getVideoPlayerBySessionId: () => player2
  };
  window.netflix = {
    appContext: { state: { playerApp: { getAPI: () => ({ videoPlayer: api }) } } },
    player: { MediaSession: { lastPlayingPlayer: graph } }
  };
  return state2;
}
function entryFor(trackId) {
  const key = trackId === "T:ja" ? "ja" : "en";
  const fixture = FIXTURES[key];
  return { trackId, profile: fixture.profile, urls: [{ url: fixture.url }] };
}

// spike/harness/main.ts
var video = document.getElementById("video");
var playerEl = document.getElementById("player");
var statusEl = document.getElementById("status");
var modeEl = document.getElementById("mode");
var overlay = createOverlay(playerEl);
var errors = [];
var stub = installStub("A", video);
var mode = "A";
var top = emptySlot("T:ja");
var bottom = emptySlot("T:en");
function emptySlot(trackId) {
  return { trackId, url: null, via: null, profile: null, index: null, cues: 0, error: null };
}
function player() {
  const nf = window.netflix;
  const api = nf?.appContext?.state?.playerApp?.getAPI?.();
  const vp = api?.videoPlayer;
  const id = vp?.getAllPlayerSessionIds?.()?.[0];
  return id ? vp.getVideoPlayerBySessionId?.(id) : null;
}
function graphRoot() {
  return window.netflix?.player?.MediaSession?.lastPlayingPlayer ?? player();
}
function metaOf(trackId) {
  const tracks = normalizeTracks(player()?.getTimedTextTrackList?.() ?? []);
  return tracks.find((t) => t.trackId === trackId);
}
function rawOf(trackId) {
  return (player()?.getTimedTextTrackList?.() ?? []).find((t) => t?.trackId === trackId);
}
function setMode(next) {
  mode = next;
  stub = installStub(next, video);
  top = emptySlot("T:ja");
  bottom = emptySlot("T:en");
  errors.length = 0;
  render();
}
async function fillSlot(slot) {
  const meta = metaOf(slot.trackId);
  if (!meta) {
    slot.error = "track missing";
    errors.push(`${slot.trackId}: track missing`);
    return slot;
  }
  const previous = player()?.getTimedTextTrack?.();
  const resolved = await resolveTrackUrl(meta, rawOf(slot.trackId), {
    now: () => performance.now(),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    getGraphRoot: graphRoot,
    setTimedTextTrack: (raw) => player()?.setTimedTextTrack?.(raw)
  }, { allowSwitch: true, previousTrack: previous, pollMs: 100, timeoutMs: 3e3 });
  if (!resolved) {
    slot.error = "no url";
    errors.push(`${slot.trackId}: no url (mode ${mode})`);
    return slot;
  }
  try {
    const response = await fetch(resolved.url, { credentials: "include" });
    const text = await response.text();
    const cues = parseSubtitle(resolved.profile, text);
    slot.url = resolved.url;
    slot.via = resolved.via;
    slot.profile = resolved.profile;
    slot.index = new CueIndex(cues);
    slot.cues = cues.length;
    if (cues.some((c) => c.image)) errors.push(`${slot.trackId}: contains image-based cues`);
  } catch (err) {
    slot.error = String(err);
    errors.push(`${slot.trackId}: fetch failed ${String(err)}`);
  }
  return slot;
}
async function resolveAll() {
  errors.length = 0;
  [top, bottom] = await Promise.all([fillSlot(emptySlot("T:ja")), fillSlot(emptySlot("T:en"))]);
  render();
  return state();
}
function seek(t) {
  video.currentTime = t;
  render();
}
function render() {
  const textTop = top.index ? joinCues(top.index.find(video.currentTime)) : "";
  const textBottom = bottom.index ? joinCues(bottom.index.find(video.currentTime)) : "";
  overlay.update(textTop, textBottom);
  const describe = (slot) => slot.error ? `<span class="bad">${slot.error}</span>` : slot.url ? `${slot.via} \xB7 ${slot.profile} \xB7 ${slot.cues} cues \xB7 ${slot.url}` : "\u672A\u89E3\u6790";
  statusEl.innerHTML = [
    `mode=${mode}  t=${video.currentTime.toFixed(2)}s  switches=${stub.switches}`,
    `top   ${top.trackId}: ${describe(top)}`,
    `bottom ${bottom.trackId}: ${describe(bottom)}`,
    `overlay: ${JSON.stringify({ top: textTop, bottom: textBottom })}`,
    errors.length ? `errors:
- ${errors.join("\n- ")}` : "errors: none"
  ].join("\n");
}
function state() {
  const shadow = overlay.root.shadowRoot;
  const read = (slot) => shadow?.querySelector(`[data-slot="${slot}"]`)?.textContent ?? "";
  const slim = (slot) => ({
    trackId: slot.trackId,
    url: slot.url,
    via: slot.via,
    profile: slot.profile,
    cues: slot.cues,
    error: slot.error
  });
  return {
    mode,
    top: slim(top),
    bottom: slim(bottom),
    text: { top: read("top"), bottom: read("bottom") },
    insidePlayer: playerEl.contains(overlay.root),
    switches: stub.switches,
    errors: [...errors]
  };
}
var raf = 0;
var tick = () => {
  render();
  raf = requestAnimationFrame(tick);
};
cancelAnimationFrame(raf);
tick();
document.getElementById("mode")?.addEventListener("change", () => setMode(modeEl.value));
document.getElementById("resolve")?.addEventListener("click", () => void resolveAll());
document.getElementById("fs")?.addEventListener("click", () => {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void playerEl.requestFullscreen();
});
document.querySelectorAll("[data-seek]").forEach((el) => {
  el.addEventListener("click", () => seek(Number(el.dataset["seek"])));
});
window.__harness = { setMode, resolveAll, seek, state };
render();
