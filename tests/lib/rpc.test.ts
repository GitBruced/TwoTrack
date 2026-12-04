import { describe, expect, it } from 'vitest';
import { callMain } from '../../src/lib/rpc';
import type { MainRequest, MainState } from '../../src/lib/protocol';

const respond = (handler: (req: MainRequest) => void): (() => void) => {
  const listener = (event: MessageEvent): void => {
    const data = event.data as MainRequest | null;
    if (!data || data.__tt !== 'req') return;
    handler(data);
  };
  window.addEventListener('message', listener);
  return () => window.removeEventListener('message', listener);
};

describe('callMain', () => {
  it('resolves the reply for the matching request id', async () => {
    const off = respond((req) => {
      window.postMessage({ __tt: 'res', id: req.id, ok: true, data: { movieId: '1', tracks: [], activeTrackId: null, audioBcp47: null, videoSec: 0, playing: false } }, location.origin);
    });
    try {
      const state = await callMain<MainState>('state', {}, 1000);
      expect(state).toMatchObject({ movieId: '1' });
    } finally {
      off();
    }
  });

  it('resolves null on error replies', async () => {
    const off = respond((req) => {
      window.postMessage({ __tt: 'res', id: req.id, ok: false, error: 'no player' }, location.origin);
    });
    try {
      expect(await callMain('resolve', { trackId: 'x' }, 500)).toBeNull();
    } finally {
      off();
    }
  });

  it('resolves null when nothing answers in time', async () => {
    const started = Date.now();
    expect(await callMain('clock', {}, 150)).toBeNull();
    expect(Date.now() - started).toBeGreaterThanOrEqual(120);
  });
});
