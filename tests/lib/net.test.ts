import { describe, expect, it } from 'vitest';
import { fetchSubtitleText, hasBridge, isAllowedSubtitleUrl } from '../../src/lib/net';

describe('isAllowedSubtitleUrl', () => {
  it('accepts netflix, nflxso and nflxvideo hosts over https', () => {
    expect(isAllowedSubtitleUrl('https://www.netflix.com/watch/1')).toBe(true);
    expect(isAllowedSubtitleUrl('https://ipv6-c002-tsa001-cht-isp.1.oca.nflxvideo.net/?o=1&v=331')).toBe(true);
    expect(isAllowedSubtitleUrl('https://occ-0-1.1.nflxso.net/x.ttml')).toBe(true);
  });

  it('rejects http, lookalikes and junk', () => {
    expect(isAllowedSubtitleUrl('http://ipv6-c002.1.oca.nflxvideo.net/?o=1')).toBe(false);
    expect(isAllowedSubtitleUrl('https://evil.example/?u=nflxvideo.net')).toBe(false);
    expect(isAllowedSubtitleUrl('https://nflxvideo.net.evil.example/x')).toBe(false);
    expect(isAllowedSubtitleUrl('not a url')).toBe(false);
  });
});

describe('bridge transport', () => {
  it('reports no bridge when nothing answers the ping', async () => {
    expect(await hasBridge(120)).toBe(false);
  });

  it('round-trips a fetch through the bridge once one answers', async () => {
    const onMessage = (event: MessageEvent): void => {
      const data = event.data as Record<string, unknown> | null;
      if (!data) return;
      if (data['__tt'] === 'ping') window.postMessage({ __tt: 'pong' }, location.origin);
      if (data['__tt'] === 'fetch') {
        window.postMessage(
          { __tt: 'fetch-result', id: data['id'], ok: true, status: 200, text: 'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nhi' },
          location.origin,
        );
      }
    };
    window.addEventListener('message', onMessage);
    try {
      const result = await fetchSubtitleText('https://ipv4-c001.1.oca.nflxvideo.net/?t=x');
      expect(result.via).toBe('extension');
      expect(result.status).toBe(200);
      expect(result.text).toContain('WEBVTT');
    } finally {
      window.removeEventListener('message', onMessage);
    }
  });
});
