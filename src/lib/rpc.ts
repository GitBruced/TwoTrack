import type { MainData, MainOp, MainReply, MainRequest } from './protocol';

const pending = new Map<string, (reply: MainReply) => void>();
let installed = false;
let seq = 0;

function install(): void {
  if (installed) return;
  installed = true;
  window.addEventListener('message', (event: MessageEvent) => {
    if (event.source !== window && event.source !== null) return;
    const data = event.data as MainReply | null;
    if (!data || data.__tt !== 'res') return;
    const callback = pending.get(data.id);
    if (!callback) return;
    pending.delete(data.id);
    callback(data);
  });
}

/**
 * Ask the MAIN-world script for player data. Resolves null on timeout or when
 * the reply is an error, so callers can degrade instead of throwing.
 */
export function callMain<T extends MainData>(
  op: MainOp,
  args: { trackId?: string; allowSwitch?: boolean } = {},
  timeoutMs = 8000,
): Promise<T | null> {
  install();
  const id = `tt${(++seq).toString(36)}-${Date.now().toString(36)}`;
  const request: MainRequest = { __tt: 'req', id, op };
  if (args.trackId !== undefined) request.trackId = args.trackId;
  if (args.allowSwitch !== undefined) request.allowSwitch = args.allowSwitch;

  return new Promise<T | null>((resolve) => {
    const timer = window.setTimeout(() => {
      pending.delete(id);
      resolve(null);
    }, timeoutMs);
    pending.set(id, (reply) => {
      window.clearTimeout(timer);
      resolve(reply.ok ? (reply.data as T) : null);
    });
    window.postMessage(request, location.origin);
  });
}
