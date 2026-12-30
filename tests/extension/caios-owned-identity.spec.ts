import { test, expect } from './harness';

test('owned document identity observes real Chromium reload and selection', async ({ user, connect }) => {
  const page = await user.openTab('IdentityFixture');
  const other = await user.openTab('UnselectedFixture');
  const client = await connect('owned-identity', { tabs: ['IdentityFixture'] });
  const url = user.urlOf('IdentityFixture');

  const read = async () => {
    const r = await client.mcp.callTool({ name: 'browser_owned_identity', arguments: { url } });
    expect(r.isError).not.toBe(true);
    const body = JSON.stringify(r.content);
    expect(body).toContain('CAIOS_OWNED_DOCUMENT_V1');
    const parts = r.content as { type: string; text: string }[];
    expect(parts).toHaveLength(1);
    expect(parts[0].type).toBe('text');
    const m = parts[0].text.match(/### Result\nCAIOS_OWNED_DOCUMENT_V1 (\{[^\n]+\})/);
    expect(m).not.toBeNull();
    return JSON.parse(m![1]);
  };
  const first = await read();
  expect(await read()).toEqual(first);
  await page.reload();
  const second = await read();
  expect(second.attachmentId).toBe(first.attachmentId);
  expect(second.targetId).toBe(first.targetId);
  expect(second.loaderId).not.toBe(first.loaderId);
  const wrong = await client.mcp.callTool({ name: 'browser_owned_identity', arguments: { url: other.url() } });
  expect(wrong.isError).toBe(true);
  await client.openTab('SecondOwnedFixture');
  const multi = await client.mcp.callTool({ name: 'browser_owned_identity', arguments: { url } });
  expect(multi.isError).toBe(true);
});
