import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
    regroups: [{ parent: 'ul.cards' }],
    reorders: [
      {
        parentSelector: 'ul.cards',
        tagName: 'ul',
        sourceFile: 'src/Card.tsx',
        lineNumber: 5,
        sharedSource: false,
        items: [
          { index: 0, newIndex: 1, label: 'Save', sourceFile: 'src/Card.tsx', lineNumber: 6 },
          { index: 1, newIndex: 0, label: 'More', sourceFile: 'src/Card.tsx', lineNumber: 7 },
        ],
      },
    ],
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
  const response = await client.callTool({ name: 'handoff_pr_body', arguments: { handoff, results, reordersApplied: [0] } });
  await client.close();

  expect(response.isError).toBeFalsy();
  expect((response.content as { text: string }[])[0].text).toContain('`ul.cards`, `src/Card.tsx:5`: changed in this pull request');
  expect((response.content as { text: string }[])[0].text).toContain('Kept the existing color on line 6');
  expect((response.content as { text: string }[])[0].text).toBe(formatHandoffPrBody(handoff, results, [0]));
});

it('takes 3D changes: writes the one with a JSX line and names the line that made the other', async () => {
  const root = await mkdtemp(join(tmpdir(), 'pa-mcp-'));
  const room = join(root, 'Room.tsx');
  await writeFile(room, '<group\n  position={[-2, 0, 0]}\n/>\n');
  const edit = {
    elementSelector: 'canvas',
    tagName: 'group',
    sourceFile: 'Room.tsx',
    lineNumber: 1,
    targetScope: 'this-instance' as const,
    state: 'normal' as const,
    stylingSystem: 'jsx-props' as const,
    changes: [{ property: 'position', oldValue: '[-2, 0, 0]', newValue: '[-1, 0, 0]' }],
  };
  const handoff = {
    url: 'http://localhost:3000/',
    viewport: { width: 1440, height: 900 },
    edits: [edit, { ...edit, sourceFile: null, lineNumber: null, madeAt: 'app/Desk.tsx:646' }],
    annotations: [],
  };
  const client = new Client({ name: 'test', version: '0.0.0' });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [fileURLToPath(new URL('../dist/index.js', import.meta.url))],
      env: { PIXELAGENT_PROJECT_ROOT: root },
    })
  );
  const call = async (name: string, args: Record<string, unknown>) =>
    ((await client.callTool({ name, arguments: args })).content as { text: string }[])[0].text;
  const { results } = JSON.parse(await call('apply_handoff', { handoff }));
  const body = await call('handoff_pr_body', { handoff, results });
  await client.close();

  expect(results.map((result: { ok: boolean }) => result.ok)).toEqual([true, false]);
  expect(await readFile(room, 'utf-8')).toContain('position={[-1, 0, 0]}');
  expect(body).toContain('`app/Desk.tsx:646`');
  await rm(root, { recursive: true });
});
