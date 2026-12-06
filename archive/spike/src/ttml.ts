import type { Cue } from './types.js';

export interface TimingContext {
  /** ticks per second (`ttp:tickRate`) */
  tickRate: number;
  frameRate: number;
  frameRateMultiplier: number;
}

const DEFAULT_END_S = 10;
const BR = '\u0001';
const LOCAL = /^[^:]*:/;

export function localName(el: { localName?: string | null; nodeName: string }): string {
  const raw = (el.localName ?? el.nodeName ?? '').toLowerCase();
  return raw.replace(LOCAL, '');
}

function attr(el: Element, name: string): string | null {
  const direct = el.getAttribute(name);
  if (direct !== null) return direct;
  for (const a of Array.from(el.attributes)) {
    if (a.name === name || a.localName === name) return a.value;
  }
  return null;
}

/** TTML clock-value → seconds. Handles clock time, frame time, ticks and offsets. */
export function parseClockValue(raw: string | null | undefined, ctx: TimingContext): number | null {
  if (raw == null) return null;
  const v = raw.trim();
  if (!v) return null;

  const ticks = /^(\d+(?:\.\d+)?)t$/.exec(v);
  if (ticks) return Number(ticks[1]) / ctx.tickRate;

  const offset = /^(\d+(?:\.\d+)?)(h|m|s|ms)$/.exec(v);
  if (offset) {
    const n = Number(offset[1]);
    switch (offset[2]) {
      case 'h': return n * 3600;
      case 'm': return n * 60;
      case 'ms': return n / 1000;
      default: return n;
    }
  }

  const frames = /^(\d+):(\d{1,2}):(\d{1,2}):(\d{1,3})$/.exec(v);
  if (frames) {
    const h = Number(frames[1]);
    const mi = Number(frames[2]);
    const s = Number(frames[3]);
    const f = Number(frames[4]);
    return h * 3600 + mi * 60 + s + (f / ctx.frameRate) * ctx.frameRateMultiplier;
  }

  const clock = /^(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?$/.exec(v);
  if (clock) {
    const h = clock[1] ? Number(clock[1]) : 0;
    const frac = clock[4] ? Number(`0.${clock[4].padEnd(3, '0')}`) : 0;
    return h * 3600 + Number(clock[2]) * 60 + Number(clock[3]) + frac;
  }

  if (/^\d+(?:\.\d+)?$/.test(v)) return Number(v);
  return null;
}

export function parseTimingContext(root: Element): TimingContext {
  const tickRate = Number(attr(root, 'tickRate') ?? '') || 10_000_000;
  const frameRate = Number(attr(root, 'frameRate') ?? '') || 25;
  const parts = (attr(root, 'frameRateMultiplier') ?? '').trim().split(/\s+/).map(Number);
  const frameRateMultiplier = parts.length === 2 && parts[0] && parts[1] ? (parts[0] as number) / (parts[1] as number) : 1;
  return { tickRate, frameRate, frameRateMultiplier };
}

interface DraftCue {
  start: number;
  end: number;
  text: string;
  image?: string;
  inferredEnd: boolean;
}

function textOf(el: Element): { text: string; image?: string } {
  const parts: string[] = [];
  let image: string | undefined;

  const walk = (node: Node): void => {
    if (node.nodeType === 3) {
      parts.push(node.nodeValue ?? '');
      return;
    }
    if (node.nodeType !== 1) return;
    const e = node as Element;
    const name = localName(e);
    if (name === 'br') {
      parts.push(BR);
      return;
    }
    if (name === 'image') {
      const src = (attr(e, 'src') ?? e.textContent ?? '').trim();
      if (src) image = src;
      return;
    }
    if (name === 'metadata' || name === 'rt' || name === 'rp') return;
    for (const child of Array.from(e.childNodes)) walk(child);
  };

  walk(el);
  const text = parts
    .join('')
    .replace(/[ \t\r\n\f\v]+/g, ' ')
    .split(BR)
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');

  return image ? { text, image } : { text };
}

export function parseTTML(xml: string): Cue[] {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const root = doc.documentElement;
  if (!root || localName(root) !== 'tt') return [];
  if (doc.getElementsByTagName('parsererror').length > 0) return [];

  const ctx = parseTimingContext(root);
  const drafts: DraftCue[] = [];

  const visit = (el: Element, base: number): void => {
    const name = localName(el);
    if (name === 'head' || name === 'styling' || name === 'layout' || name === 'metadata') return;

    if (name === 'p') {
      const begin = parseClockValue(attr(el, 'begin'), ctx);
      const endAttr = parseClockValue(attr(el, 'end'), ctx);
      const dur = parseClockValue(attr(el, 'dur'), ctx);
      if (begin === null) return;
      const start = base + begin;
      const explicitEnd = endAttr !== null ? base + endAttr : dur !== null ? start + dur : null;
      const { text, image } = textOf(el);
      if (!text && !image) return;
      drafts.push({
        start,
        end: explicitEnd ?? start + DEFAULT_END_S,
        text,
        ...(image ? { image } : {}),
        inferredEnd: explicitEnd === null,
      });
      return;
    }

    const own = parseClockValue(attr(el, 'begin'), ctx);
    const next = own !== null ? base + own : base;
    for (const child of Array.from(el.children)) visit(child, next);
  };

  const body = Array.from(root.getElementsByTagNameNS('*', 'body'))[0] ?? null;
  if (body) visit(body, 0);
  else for (const child of Array.from(root.children)) visit(child, 0);

  return finalize(drafts);
}

export function finalize(drafts: DraftCue[]): Cue[] {
  const sorted = drafts
    .filter((c) => Number.isFinite(c.start) && c.end > c.start)
    .sort((a, b) => a.start - b.start || a.end - b.end);

  for (let i = 0; i < sorted.length; i++) {
    const cur = sorted[i];
    if (!cur || !cur.inferredEnd) continue;
    const next = sorted[i + 1];
    if (next && next.start > cur.start && next.start < cur.end) cur.end = next.start;
  }

  const seen = new Set<string>();
  const out: Cue[] = [];
  for (const c of sorted) {
    const key = `${c.start}|${c.end}|${c.text}|${c.image ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const cue: Cue = { start: c.start, end: c.end, text: c.text };
    if (c.image) cue.image = c.image;
    out.push(cue);
  }
  return out;
}
