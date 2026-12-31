import { mkdtemp, readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { runSetup } from './setup.js';

describe('runSetup', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'pixelagent-setup-'));
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  it('writes the MCP server where Claude Code, Cursor, Gemini CLI and Codex read it', async () => {
    await runSetup(root);

    for (const path of ['.mcp.json', '.cursor/mcp.json', '.gemini/settings.json']) {
      const config = JSON.parse(await readFile(join(root, path), 'utf-8'));
      expect(config.mcpServers.pixelagent.args).toEqual(['-y', '@pixelagent/mcp']);
    }
    expect(existsSync(join(root, '.claude', 'mcp.json'))).toBe(false);

    const codex = await readFile(join(root, '.codex', 'config.toml'), 'utf-8');
    expect(codex).toContain('[mcp_servers.pixelagent]');
    expect(codex).toContain(`PIXELAGENT_PROJECT_ROOT = ${JSON.stringify(root)}`);

    for (const file of ['AGENTS.md', 'GEMINI.md']) {
      expect(await readFile(join(root, file), 'utf-8')).toContain('.claude/skills/pixelagent-mcp/SKILL.md');
    }
  });

  it('keeps existing Gemini settings, Codex config and AGENTS.md content, and does not duplicate on rerun', async () => {
    await mkdir(join(root, '.codex'));
    await writeFile(join(root, '.codex', 'config.toml'), 'model = "gpt-5"\n');
    await writeFile(join(root, 'AGENTS.md'), '# House rules\n');
    await mkdir(join(root, '.gemini'));
    await writeFile(join(root, '.gemini', 'settings.json'), JSON.stringify({ ui: { theme: 'GitHub' } }));

    await runSetup(root);
    await runSetup(root);

    const codex = await readFile(join(root, '.codex', 'config.toml'), 'utf-8');
    expect(codex).toContain('model = "gpt-5"');
    expect(codex.split('[mcp_servers.pixelagent]')).toHaveLength(2);

    const gemini = JSON.parse(await readFile(join(root, '.gemini', 'settings.json'), 'utf-8'));
    expect(gemini.ui).toEqual({ theme: 'GitHub' });
    expect(gemini.mcpServers.pixelagent.command).toBe('npx');

    const agents = await readFile(join(root, 'AGENTS.md'), 'utf-8');
    expect(agents).toContain('# House rules');
    expect(agents.split('pixelagent-mcp/SKILL.md')).toHaveLength(2);
  });

  it('prints the remaining install steps for the framework in package.json', async () => {
    const printed = async (dependencies: Record<string, string>) => {
      const log = vi.spyOn(console, 'log').mockImplementation(() => {});
      await writeFile(join(root, 'package.json'), JSON.stringify({ dependencies }));
      await runSetup(root);
      return log.mock.calls.flat().join('\n');
    };

    const vite = await printed({ vite: '^6.0.0' });
    expect(vite).toContain('import.meta.env.DEV && <PixelAgent />');
    expect(vite).toContain('@pixelagent/mcp/source-plugin');

    const next = await printed({ next: '^15.0.0' });
    expect(next).toContain("'use client'");
    expect(next).toContain("process.env.NODE_ENV !== 'production'");
    expect(next).toContain('@pixelagent/mcp/next-loader');
    expect(next).toContain('@pixelagent/mcp/next-route');
    expect(next).not.toContain('source-plugin');
  });
});
