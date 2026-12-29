# @pixelagent/mcp

The local half of [PixelAgent](https://github.com/BryanOoh/pixelAgent#readme): an MCP server your coding agent calls to patch source files, and two Vite dev-server plugins.

You rarely install the server yourself. `npx pixelagent setup` registers it for Claude Code, Codex, Cursor and Gemini CLI, and they start it with `npx -y @pixelagent/mcp`.

## Vite plugins

```bash
npm install -D @pixelagent/mcp
```

```ts
// vite.config.ts
import { pixelagentSourcePlugin } from '@pixelagent/mcp/source-plugin';
import { pixelagentVitePlugin } from '@pixelagent/mcp/vite-plugin';

export default defineConfig({
  plugins: [pixelagentSourcePlugin(), react(), pixelagentVitePlugin()],
});
```

`pixelagentSourcePlugin` stamps each element with its file and line and has to come before `react()`. `pixelagentVitePlugin` adds the endpoint the toolbar's Apply button writes through; it accepts requests only from your own computer and from a page that dev server served. Both run in the dev server only.

## MCP tools

| Tool | What it does |
|---|---|
| `apply_visual_diff` | Patches the declared properties of one Apply payload |
| `apply_handoff` | Applies a reviewer's handoff; edits to one source file are all-or-nothing |
| `handoff_pr_body` | Builds a pull request description from a handoff and its results |
| `resolve_element` | Finds the source file and line for a selector |
| `get_design_tokens` | Reads the project's Tailwind scale and CSS variables |

## License

MIT
