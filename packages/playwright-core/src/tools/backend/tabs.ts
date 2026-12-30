/**
 * Copyright (c) Microsoft Corporation.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 * http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import * as z from 'zod';
import { defineTool } from './tool';
import { renderTabsMarkdown } from './response';
import { observeOwnedDocument, settleWithin } from './caiosBoundedTab';

const browserTabs = defineTool({
  capability: 'core-tabs',

  schema: {
    name: 'browser_tabs',
    title: 'Manage tabs',
    description: 'List, create, close, or select a browser tab.',
    inputSchema: z.object({
      action: z.enum(['list', 'new', 'close', 'select']).describe('Operation to perform'),
      index: z.number().optional().describe('Tab index, used for close/select. If omitted for close, current tab is closed.'),
      url: z.string().optional().describe('URL to navigate to in the new tab, used for new.'),
      isolatedContext: z.string().optional().describe('Name of an isolated browser context to create the new tab in, used for new. Tabs in the same isolated context share cookies and storage, tabs in different contexts are fully isolated. If omitted or "default", the tab is created in the default context.'),
    }),
    type: 'action',
  },

  handle: async (context, params, response) => {
    switch (params.action) {
      case 'list': {
        // A pre-existing tab can stall during initialization (including prerendered tabs).
        // Continue with already-announced tabs rather than hang the entire MCP call.
        await settleWithin(context.ensureTab(), 4_000);
        break;
      }
      case 'new': {
        const tab = await context.newTab(params.isolatedContext);
        if (params.url) {
          const url = await tab.checkUrlAndNavigate(params.url);
          response.setIncludeSnapshot();
          response.addAction({ name: 'navigate', url });
        }
        break;
      }
      case 'close': {
        await context.closeTab(params.index);
        break;
      }
      case 'select': {
        if (params.index === undefined)
          throw new Error('Tab index is required');
        await context.selectTab(params.index);
        break;
      }
    }
    const tabHeaders = await Promise.all(context.tabs().map(async tab => {
      // Reading a title through CDP may hang for an otherwise-open tab.
      // Preserve the URL and index so the user can still select an approved tab.
      const header = await settleWithin(tab.headerSnapshot(), 3_000);
      return header ?? {
        title: '[title unavailable]',
        url: tab.page.url(),
        current: tab.isCurrentTab(),
        crashed: tab.crashed,
        console: { total: 0, warnings: 0, errors: 0 },
        changed: true,
      };
    }));
    const result = renderTabsMarkdown(tabHeaders);
    response.addTextResult(result.join('\n'));
  },
});

const ownedIdentity = defineTool({
  capability: 'core-tabs',
  schema: {
    name: 'browser_owned_identity',
    title: 'Read owned browser document identity',
    description: 'Observe browser-owned target, frame, and document loader for the one already selected extension tab at the exact expected URL. Does not authorize or perform actions.',
    inputSchema: z.object({ url: z.string() }).strict(),
    type: 'readOnly',
  },
  handle: async (context, params, response) => {
    // No new attachment, target selection, navigation or CDP permission.
    // The in-process MCP's existing Chromium page owns the root CDP session.
    const [tab] = context.tabs();
    if (!context.config.extension || !tab || context.tabs().length !== 1 ||
        !tab.isCurrentTab() || tab.crashed || !params.url || tab.page.url() !== params.url)
      throw new Error('Owned browser document unavailable');
    const page = tab.page as unknown as {
      _guid: string;
      _connection: { toImpl?: (page: unknown) => {
        delegate?: { _targetId?: string; _mainFrameSession?: {
          _client?: { send: (method: 'Page.getFrameTree') => Promise<unknown> }
        } }
      } }
    };
    const implementation = page._connection.toImpl?.(page);
    const delegate = implementation?.delegate;
    const client = delegate?._mainFrameSession?._client;
    if (!client || !delegate?._targetId)
      throw new Error('Owned Chromium document unavailable');
    const stillOwned = () => context.tabs().length === 1 && context.tabs()[0] === tab &&
      tab.isCurrentTab() && !tab.crashed && !tab.page.isClosed() && tab.page.url() === params.url &&
      page._connection.toImpl?.(page) === implementation &&
      implementation?.delegate?._mainFrameSession?._client === client;
    const identity = await observeOwnedDocument(params.url, page._guid, delegate._targetId,
        () => client.send('Page.getFrameTree'), stillOwned);
    response.addTextResult('CAIOS_OWNED_DOCUMENT_V1 ' + JSON.stringify(identity));
  },
});

export default [
  browserTabs,
  ownedIdentity,
];
