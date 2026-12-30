/**
 * CAIOS browser-tab list recovery for unresolved page operations.
 *
 * This does not bypass the extension's user tab-approval boundary.
 * Only use for best-effort read-only tab enumeration; never for actions.
 */
export async function settleWithin<T>(operation: Promise<T>, ms: number): Promise<T | undefined> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation.catch(() => undefined),
      new Promise<undefined>(resolve => {
        timeout = setTimeout(() => resolve(undefined), ms);
      })
    ]);
  } finally {
    if (timeout !== undefined)
      clearTimeout(timeout);
  }
}

// A browser-owned top-level frame and loader distinguish same-URL reloads.
// This proves an observation only, not an atomic authorization for an action.
export type OwnedDocumentIdentity = {
  attachmentId: string;
  targetId: string;
  frameId: string;
  loaderId: string;
};

export async function observeOwnedDocument(
    expectedUrl: string, attachmentId: string, targetId: string,
    readFrameTree: () => Promise<unknown>, stillOwned: () => boolean): Promise<OwnedDocumentIdentity> {
  const id = (value: unknown): value is string =>
    typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
  const url = new URL(expectedUrl);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password ||
      !/^page@[a-zA-Z0-9_-]{1,96}$/.test(attachmentId) || !id(targetId) || !stillOwned())
    throw new Error('Owned browser document unavailable');
  const read = async () => {
    const raw = await settleWithin(readFrameTree(), 2000) as {
      frameTree?: { frame?: { id?: unknown; loaderId?: unknown; url?: unknown; securityOrigin?: unknown; parentId?: unknown } }
    } | undefined;
    const frame = raw?.frameTree?.frame;
    if (!frame || frame.parentId || !id(frame.id) || !id(frame.loaderId) ||
        frame.url !== expectedUrl || frame.securityOrigin !== url.origin || !stillOwned())
      throw new Error('Owned browser document unavailable');
    return { attachmentId, targetId, frameId: frame.id, loaderId: frame.loaderId };
  };
  const first = await read();
  const second = await read();
  if (first.frameId !== second.frameId || first.loaderId !== second.loaderId)
    throw new Error('Owned browser document changed');
  return second;
}
