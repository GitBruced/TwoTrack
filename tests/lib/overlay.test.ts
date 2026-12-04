import { describe, expect, it } from 'vitest';
import { createOverlay } from '../../src/lib/overlay';

describe('createOverlay', () => {
  it('renders both rows, a notice line, and cleans up', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const overlay = createOverlay(host);
    overlay.update('上の行', 'bottom line');
    overlay.notice('字幕同步中…');

    const shadow = overlay.root.shadowRoot;
    expect(shadow).not.toBeNull();
    expect(shadow?.querySelector('[data-slot="top"]')?.textContent).toBe('上の行');
    expect(shadow?.querySelector('[data-slot="bottom"]')?.textContent).toBe('bottom line');
    expect(shadow?.querySelector('[data-slot="notice"]')?.textContent).toBe('字幕同步中…');

    overlay.notice('');
    expect(shadow?.querySelector('[data-slot="notice"]')?.textContent).toBe('');

    overlay.destroy();
    expect(overlay.root.isConnected).toBe(false);
    host.remove();
  });

  it('makes the container positioned so the overlay can sit inside it', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    createOverlay(host).destroy();
    expect(host.style.position).toBe('relative');
    host.remove();
  });
});
