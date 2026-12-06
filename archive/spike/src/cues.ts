import type { Cue } from './types.js';

/**
 * Cue lookup for a rAF render loop. `find(t)` returns every cue active at `t`,
 * in chronological order, in O(log n + k) using a prefix-max of `end` so long
 * cues are never missed behind a run of short ones.
 */
export class CueIndex {
  readonly cues: Cue[];
  private readonly starts: number[];
  private readonly prefixMaxEnd: number[];

  constructor(cues: Cue[]) {
    this.cues = [...cues].sort((a, b) => a.start - b.start || a.end - b.end);
    this.starts = this.cues.map((c) => c.start);
    let max = Number.NEGATIVE_INFINITY;
    this.prefixMaxEnd = this.cues.map((c) => {
      max = Math.max(max, c.end);
      return max;
    });
  }

  get length(): number {
    return this.cues.length;
  }

  /** index of the last cue whose start <= t, or -1 */
  private lastStartedAt(t: number): number {
    let lo = 0;
    let hi = this.starts.length - 1;
    let ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if ((this.starts[mid] as number) <= t) {
        ans = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return ans;
  }

  find(t: number): Cue[] {
    const out: Cue[] = [];
    let i = this.lastStartedAt(t);
    while (i >= 0 && (this.prefixMaxEnd[i] as number) > t) {
      const cue = this.cues[i];
      if (cue && cue.end > t) out.push(cue);
      i--;
    }
    return out.reverse();
  }

  /** true when at least one cue is active at `t` */
  has(t: number): boolean {
    let i = this.lastStartedAt(t);
    while (i >= 0 && (this.prefixMaxEnd[i] as number) > t) {
      const cue = this.cues[i];
      if (cue && cue.end > t) return true;
      i--;
    }
    return false;
  }
}

/** Join active cues into one block; identical lines (Netflix repeats some
 *  cues per position) are collapsed. */
export function joinCues(cues: Cue[], maxLines = 3): string {
  const lines: string[] = [];
  for (const cue of cues) {
    for (const line of cue.text.split('\n')) {
      const trimmed = line.trim();
      if (trimmed && !lines.includes(trimmed)) lines.push(trimmed);
    }
  }
  return lines.slice(0, maxLines).join('\n');
}
