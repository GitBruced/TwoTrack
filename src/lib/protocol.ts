import type { TrackMeta } from './types';

export interface MainState {
  movieId: string;
  tracks: TrackMeta[];
  activeTrackId: string | null;
  audioBcp47: string | null;
  videoSec: number;
  playing: boolean;
}

export interface MainResolve {
  url: string;
  profile: string;
  via: 'A' | 'C+D';
  elapsedMs: number;
}

export interface MainClock {
  playerMs: number;
  videoSec: number;
}

export type MainOp = 'state' | 'resolve' | 'clock';
export type MainData = MainState | MainResolve | MainClock;

export interface MainRequest {
  __tt: 'req';
  id: string;
  op: MainOp;
  trackId?: string;
  allowSwitch?: boolean;
}

export type MainReply =
  | { __tt: 'res'; id: string; ok: true; data: MainData }
  | { __tt: 'res'; id: string; ok: false; error: string };
