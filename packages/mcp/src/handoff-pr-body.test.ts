import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { expect, it } from 'vitest';
import { formatHandoffPrBody } from '@pixelagent/shared';

it('handoff_pr_body returns the formatter output for the same handoff and results', async () => {
  const handoff = {
    kind: 'pixelagent-handoff',
    schemaVersion: 1,
    url: 'https://preview.example.com/pricing',
    viewport: { width: 1440, height: 900 },
    commit: 'a1b2c3d',
    createdAt: 1,
    reorders: [{ parent: 'ul.cards' }],
    edits: [
      {
        schemaVersion: 1,
        elementSelector: 'button.cta',
        tagName: 'button',
        sourceFile: 'src/Card.tsx',
        lineNumber: 6,
        targetScope: 'this-instance' as const,
        state: 'normal' as const,
        stylingSystem: 'inline' as const,
        changes: [{ property: 'color', oldValue: 'black', newValue: 'red' }],
      },
    ],
    annotations: [{ id: 'n1', selector: 'h1', note: 'Looks cramped', createdAt: 1 }],
  };
  const results = [{ index: 0, ok: true, result: { success: true, patchedFile: 'src/Card.tsx', linesChanged: [6], warnings: ['Kept the existing color on line 6'] } }];

  const client = new Client({ name: 'test', version: '0.0.0' });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [fileURLToPath(new URL('../dist/index.js', import.meta.url))],
    })
  );
  const response = await client.callTool({ name: 'handoff_pr_body', arguments: { handoff, results } });
  await client.close();

  expect(response.isError).toBeFalsy();
  expect((response.content as { text: string }[])[0].text).toContain('Kept the existing color on line 6');
  expect((response.content as { text: string }[])[0].text).toBe(formatHandoffPrBody(handoff, results));
});
