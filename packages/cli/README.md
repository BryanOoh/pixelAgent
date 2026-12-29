# @pixelagent/cli

The setup command for [PixelAgent](https://github.com/BryanOoh/pixelAgent#readme). Run it from your project root:

```bash
npx pixelagent setup
```

It registers the PixelAgent MCP server for Claude Code (`.mcp.json`), Cursor (`.cursor/mcp.json`), Codex (`.codex/config.toml`) and Gemini CLI (`.gemini/settings.json`), writes a skill prompt to `.claude/skills/pixelagent-mcp/SKILL.md` with a pointer to it in `AGENTS.md` and `GEMINI.md`, then prints the install steps left for your framework. Other entries in the config files are kept.

## License

MIT
