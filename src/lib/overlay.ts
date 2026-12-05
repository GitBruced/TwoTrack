export interface OverlayHandle {
  readonly root: HTMLElement;
  update(top: string, bottom: string): void;
  /** transient status line ("字幕同步中…"), empty string hides it */
  notice(text: string): void;
  destroy(): void;
}

/**
 * Dual-track overlay. Mounted **inside** the player container so it survives
 * fullscreen (only the fullscreen element's subtree is painted).
 * Styles live in a shadow root: Netflix's global CSS cannot reach in.
 */
export function createOverlay(container: HTMLElement): OverlayHandle {
  const computed = getComputedStyle(container);
  if (computed.position === 'static') container.style.position = 'relative';

  const host = document.createElement('div');
  host.setAttribute('data-tt-overlay', '');
  host.style.cssText = [
    'position:absolute',
    'left:0',
    'right:0',
    'bottom:var(--tt-bottom,8%)',
    'display:flex',
    'justify-content:center',
    'pointer-events:none',
    'z-index:2147483000',
  ].join(';');

  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = `
    <style>
      :host { all: initial; }
      .wrap { position:relative; display:flex; flex-direction:column; align-items:center; gap:.35em; width:100%; }
      .row {
        max-width:92%; text-align:center; white-space:pre-wrap;
        line-height:var(--tt-line, 1.25);
        color:#fff; font-weight:500;
        text-shadow:0 0 3px #000, 0 1px 4px #000;
        background:var(--tt-bg, transparent); border-radius:6px; padding:.05em .25em;
        box-sizing:border-box;
        /* reserved so an empty row never collapses the other one's position.
           1 line box = 1em * line-height; padding adds .05em top + .05em bottom */
        visibility:hidden;
        min-height:calc(1em * var(--tt-line, 1.25) + .1em);
      }
      .row:not(:empty) { visibility:visible; }
      .row.top {
        font-size:calc(var(--tt-px, 720) * 1px * .032 * var(--tt-top-scale, 1));
        font-family:var(--tt-font-top, inherit);
      }
      .row.bottom {
        font-size:calc(var(--tt-px, 720) * 1px * .026 * var(--tt-bottom-scale, 1));
        font-family:var(--tt-font-bottom, inherit);
        opacity:.95;
      }
      .row.img { padding:0; background:transparent; }
      .row.img img { max-width:100%; display:block; }
      .notice {
        /* out of flow: showing/hiding it must not move the subtitle rows */
        position:absolute; left:0; right:0; bottom:calc(100% + .45em);
        font-size:calc(var(--tt-px, 720) * 1px * .018);
        color:#fff; opacity:.62; text-shadow:0 0 2px #000;
        letter-spacing:.02em; text-align:center;
      }
      .notice:empty { display:none; }
    </style>
    <div class="wrap">
      <div class="row top" data-slot="top"></div>
      <div class="row bottom" data-slot="bottom"></div>
      <div class="notice" data-slot="notice"></div>
    </div>`;

  const slot = (name: 'top' | 'bottom' | 'notice'): HTMLElement => {
    const el = shadow.querySelector<HTMLElement>(`[data-slot="${name}"]`);
    if (!el) throw new Error(`overlay slot ${name} missing`);
    return el;
  };

  const topEl = slot('top');
  const bottomEl = slot('bottom');
  const noticeEl = slot('notice');

  const setText = (el: HTMLElement, value: string): void => {
    if (el.textContent === value) return;
    el.textContent = value;
  };

  container.appendChild(host);

  return {
    root: host,
    update(top: string, bottom: string): void {
      host.style.setProperty('--tt-px', String(Math.max(180, container.clientHeight || 720)));
      setText(topEl, top);
      setText(bottomEl, bottom);
    },
    notice(text: string): void {
      setText(noticeEl, text);
    },
    destroy(): void {
      host.remove();
    },
  };
}
