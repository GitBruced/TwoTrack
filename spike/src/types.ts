export type Role = 'subtitles' | 'sdh' | 'forced' | 'unknown';

export interface Cue {
  /** seconds on the media timeline */
  start: number;
  end: number;
  text: string;
  /** present only for image-based (IMSC bitmap) cues */
  image?: string;
}

export interface TrackMeta {
  trackId: string;
  bcp47: string;
  label: string;
  role: Role;
  /** download profiles advertised on the track object (strategy A hint) */
  profiles: string[];
  isNone: boolean;
}

export interface ResolvedUrl {
  url: string;
  profile: string;
}

/** shape of an entry inside the player's internal text-track container */
export interface UrlEntry {
  trackId: string;
  profile: string;
  urls: Array<{ url: string }>;
}

export interface ClockSample {
  playerMs: number;
  videoSec: number;
}
