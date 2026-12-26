import assert from 'node:assert/strict';
import test from 'node:test';
import {
  OwnedTab, isLiveApprovalOrigin, isLiveApprovalTab, assertNotLiveApprovalNavigation
} from '../src/ownedTab.ts';

const live = 'https://caios-edge.taile28f03.ts.net/approvals';
const fixture = 'https://localhost:8443/approvals';

test('exclude the actual authenticated origin, not development fixtures', () => {
  for (const url of [live, live.replace('/approvals', '/'), live.replace('.net/', '.net./'),
                     live.replace('https:', 'http:'), 'blob:' + live])
    assert.equal(isLiveApprovalOrigin(url), true, url);
  for (const url of [fixture, 'https://example.com/approvals',
                     live.replace('.net/', '.net.example.com/'), undefined])
    assert.equal(isLiveApprovalOrigin(url), false, String(url));
  assert.equal(isLiveApprovalTab({url: fixture, pendingUrl: live}), true);
  assert.throws(() => assertNotLiveApprovalNavigation('Page.navigate', {url: live}));
  assert.doesNotThrow(() => assertNotLiveApprovalNavigation('Page.navigate', {url: fixture}));
});

test('owned debugger rejects live attach and commands, preserves fixture control', async () => {
  let tab = {id: 7, url: fixture};
  let announced = 0, attaches = 0, detaches = 0, commands = 0;
  let switchDuringAttach = false;
  const nop = async () => {};
  globalThis.chrome = {
    tabs: {get: async () => tab},
    debugger: {
      attach: async () => { attaches++; if (switchDuringAttach) tab = {id:7, url:live}; },
      detach: async () => { detaches++; },
      sendCommand: async () => { commands++; return 'ok'; }
    },
    action: {setBadgeText: nop, setBadgeBackgroundColor: nop, setTitle: nop}
  };
  const session = {tabClaimed: () => { announced++; }};
  const owned = new OwnedTab(tab, session, true);
  assert.equal(announced, 1);
  await owned.attach('1.3');
  assert.equal(await owned.sendCommand(undefined, 'Runtime.evaluate', {expression:'1'}), 'ok');
  await assert.rejects(owned.sendCommand(undefined, 'Page.navigate', {url:live}));
  tab = {id:7, url: fixture, pendingUrl:live};
  await assert.rejects(owned.sendCommand(undefined, 'Input.dispatchMouseEvent'));
  await assert.rejects(owned.attach('1.3'));
  assert.equal(commands, 1);
  assert.equal(attaches, 1);
  tab = {id:7, url: fixture};
  switchDuringAttach = true;
  await assert.rejects(new OwnedTab(tab, session, false).attach('1.3'));
  assert.equal(detaches, 1);
  const liveTab = new OwnedTab(tab, session, true);
  await assert.rejects(liveTab.attach('1.3'));
  assert.equal(announced, 1);
});
