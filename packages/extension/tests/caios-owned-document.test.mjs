import assert from 'node:assert/strict';
import test from 'node:test';
import { observeOwnedDocument } from '../../playwright-core/src/tools/backend/caiosBoundedTab.ts';

const u = 'https://example.com/test';
const frame = (loaderId = 'loader-1', url = u) => ({
  frameTree: { frame: { id: 'frame-1', loaderId, url, securityOrigin: 'https://example.com' } }
});
const read = (f, own = () => true) => observeOwnedDocument(u, 'page@abc123', 'target-1', f, own);

test('stable observed document uses actual top-level frame and loader', async () => {
  assert.deepEqual(await read(async () => frame()), {
    attachmentId: 'page@abc123', targetId: 'target-1', frameId: 'frame-1', loaderId: 'loader-1'
  });
  assert.equal((await read(async () => frame('loader-2'))).loaderId, 'loader-2');
});
test('reject same-URL reload during read, navigation, ownership loss and missing identity', async () => {
  let count = 0;
  await assert.rejects(read(async () => frame('loader-' + ++count)));
  await assert.rejects(read(async () => frame('loader-1', 'https://example.com/other')));
  await assert.rejects(read(async () => frame('')));
  await assert.rejects(read(async () => frame(), () => false));
  let owned = true;
  await assert.rejects(read(async () => { owned = false; return frame(); }, () => owned));
  await assert.rejects(read(async () => ({ frameTree: { frame: { ...frame().frameTree.frame, parentId: 'parent' } } })));
  await assert.rejects(read(async () => ({ frameTree: { frame: { ...frame().frameTree.frame, securityOrigin: 'https://different.example' } } })));
});
