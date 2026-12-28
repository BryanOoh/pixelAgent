# PixelAgent

> I got tired of describing pixels to my AI agent.

**🎬 Live demo + video → [bryangarage.dev/pixelagent](https://bryangarage.dev/pixelagent)**

The live DOM layer for vibe coders. Point at running code — not a screenshot. Your AI agent writes the exact diff.

## Status

`0.1.22` beta on npm — `npm install` gets the current release (see below). See [CHANGELOG.md](./CHANGELOG.md).

- **Annotate** (click → note → copy) — primary path, works day one.
- **Edit + Apply** — secondary beta surface. Source resolution works on React 18 (via fiber) and React 19 (via the new dev-only Vite plugin).

## Install

### With your agent

Open your project in Claude Code, Codex, Cursor or Gemini CLI and paste this:

```
Install PixelAgent in this project: run `npx pixelagent setup` and do every step it prints.
```

Setup registers the MCP server for all four agents, then prints the steps left for your framework (Vite or Next.js): install the packages, mount `<PixelAgent />` in development only, and on Vite add the two dev-server plugins. The agent does them and runs your build.

### By hand

```bash
npm install pixelagent
```

That's all you need — annotate works immediately, and `npx pixelagent setup` wires
up MCP auto-apply (the server runs via `npx`, no extra install). Add
`@pixelagent/mcp` only for the React 19 source plugin below.

In your app:

```tsx
import { PixelAgent } from 'pixelagent';

export default function Layout({ children }) {
  return (
    <>
      {children}
      {process.env.NODE_ENV !== 'production' && <PixelAgent />}
    </>
  );
}
```

### React 19 — opt into source resolution

React 19 removed fiber `_debugSource`. To recover exact-file Apply payloads, install
the MCP package and add its dev-only Vite plugin:

```bash
npm install -D @pixelagent/mcp
```

```ts
// vite.config.ts
import { pixelagentSourcePlugin } from '@pixelagent/mcp/source-plugin';
import { pixelagentVitePlugin } from '@pixelagent/mcp/vite-plugin';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [
    pixelagentSourcePlugin({ projectRoot: __dirname }), // must run before react()
    react(),
    pixelagentVitePlugin({ projectRoot: __dirname }),
  ],
});
```

Production builds are not transformed unless you pass `build: true` (see [Preview handoff](#preview-handoff)).

## Two modes

### Annotate in 30 seconds

1. Click **Annotate** on the floating toolbar.
2. Click any page element → type a **Note** → **Add**.
3. Session opens on the right; click toolbar **Copy** or session **Copy all** (same markdown).
4. Paste into your agent chat.

No verbosity or viewport toggles — context is included automatically.

### Edit + Apply

1. Click **Edit** on the toolbar → click an element.
2. Tweak font / spacing / color in the side panel — changes preview live on the DOM.
3. Click **Apply** → payload is sent to MCP (auto-patches the source) or copied to clipboard (paste into your agent).

### Preview handoff

For reviewers who do not have the repo: a designer or PM opens a preview deployment, edits styles on the page, and sends the developer one handoff with the exact before and after values.

Host setup, on preview builds only:

```ts
// vite.config.ts
const preview = process.env.VERCEL_ENV === 'preview'; // or your host's equivalent

pixelagentSourcePlugin({
  projectRoot: __dirname,
  build: preview,
  commit: process.env.VERCEL_GIT_COMMIT_SHA,
}),
```

```tsx
// PixelAgentDev renders nothing in a production build, so render PixelAgent directly.
{isPreview && <PixelAgent handoff />}
```

1. The reviewer clicks **Edit**, changes any number of elements, then clicks **Copy handoff**. The edits stay on the page.
2. They paste the handoff wherever the team already talks (issue, PR comment, chat).
3. The developer gives it to their agent. The agent compares the handoff's commit with the checkout, then calls the `apply_handoff` MCP tool. It checks every target line first, and edits to one source file are all-or-nothing: if one fails, the file is restored. Stylesheet rule edits (CSS Modules, global CSS) are reported one by one.

In handoff mode the reviewer can also reorder siblings: click an item in a flex or grid row (carousel photos, cards, list items), or anything inside it, then drag any item in that row, or the handle on the outline. Escape during a drag puts the item back, and Undo steps back through earlier drags even after another item was selected. Hovering the handle outlines the element that will move. The page previews the new order with CSS `order` only; the handoff records it under `reorders` as an intent.
Items a component draws itself (canvas, WebGL) have no element to drag, so the component opts in: it puts the item names on its root element as `data-pa-items='["a","b"]'` in source order, answers `pixelagent:hit` by setting `event.detail.index` to the drawn position under `detail.x`/`detail.y` (viewport pixels) and leaving it unset where there is no item, and redraws on `pixelagent:reorder` with `event.detail.order` (source indexes in the order to show). It may also answer `pixelagent:rects` by setting `event.detail.rects` to one `{left, top, width, height}` per drawn position (viewport pixels, `null` when out of view), plus `points: [[x, y], …]` around the item when its shape is not that box, as for a tilted or curved panel; PixelAgent then outlines every item, marks the one that was clicked, and while it is dragged shows a copy of its pixels under the pointer (taken from the component's `<canvas>`). A component with items out of view, such as a carousel, may also answer `pixelagent:scroll` by moving its items `event.detail.dx` pixels (positive brings in what is past the right edge); it is sent every frame while a dragged item is held at the left or right edge. The reviewer selects the component and drags the items on it directly; a drag that starts where there is no item goes to the component as usual, so a carousel still turns. PixelAgent asks for `pixelagent:rects` on every frame while the component is selected, so a component that moves on its own can hold still for the reviewer by skipping its automatic motion for a moment (250ms works) after each request. `packages/demo/src/CanvasStrip.tsx` is a working example.
`apply_handoff` does not apply reorders. The developer's agent finds where the order is defined, reorders the JSX or the array in the repository, or reports where to change it when the order comes from a CMS or an API.

#### From handoff to pull request

PixelAgent itself never commits, pushes or opens a pull request, and the reviewer never opens one. When the developer asks for a PR, their agent uses its own git tools and follows the skill prompt that `npx pixelagent setup` writes:

- One branch, one commit, holding only what `apply_handoff` changed and the reorders the agent made from the handoff.
- The PR body comes from the `handoff_pr_body` MCP tool. It is built from the handoff and the apply results: how many edits applied, each applied edit by source file with its before and after values, the stylesheet when the change was written there, and any warning the patcher raised, each edit that was not applied with its error, each reorder with its old and new order and whether the agent says it made it in this PR, and the reviewer's notes. The tool reads and writes no files.
- The agent shows the developer the diff and the body and waits for a go-ahead before it pushes.
- No PR when nothing changed: every edit failed and no reorder was made.

#### Project rules

Before applying a payload or a handoff, the agent is told to read `DESIGN.md` at the project root and then `.pixelagent/rules.md`, if they exist. Write them as plain instructions ("always use our spacing tokens"); there is no format. If a rule conflicts with a value in the handoff, the agent is told to stop and ask the developer instead of changing the value.

Limits:

- Vite only. There is no Next.js source plugin yet.
- `build: true` ships relative source paths in the bundle. Anyone who can open the preview can read them.
- A handoff copied in Annotate mode carries notes only. Pending edits live in the Edit panel; copy from there to include both.
- Without `commit`, the agent is told to stop and ask before patching.
- A handoff is text from someone else. `apply_handoff` rejects style values that could write code and files that are not `.tsx`/`.jsx`, but a text edit replaces matching text anywhere in the file. Read the diff before you commit.
- A line that opens two elements (`<li><a>`) can only be edited through its first element; edits to the second are refused.

## Quick start (from source)

```bash
git clone https://github.com/BryanOoh/pixelAgent.git && cd pixelAgent
npm install
npm run build
npm run dev              # demo at http://localhost:5173
npm test                 # 80 tests
npx pixelagent setup     # configure MCP for Claude Code / Cursor / Codex / Gemini CLI
```

## Project structure

```
pixelAgent/
└── packages/
    ├── shared/            # @pixelagent/shared — types & DOM utilities
    ├── pixelagent/        # React component
    ├── mcp/               # @pixelagent/mcp server (+ vite-plugin, source-plugin)
    ├── cli/               # npx pixelagent setup
    └── demo/              # Vite dev fixture
```

## Packages

| Package | Description |
|---------|-------------|
| [`pixelagent`](https://www.npmjs.com/package/pixelagent) | React component — floating toolbar, annotate + edit panel |
| [`@pixelagent/mcp`](https://www.npmjs.com/package/@pixelagent/mcp) | Local MCP server + dev-only Vite plugins (apply, source) |
| [`@pixelagent/cli`](https://www.npmjs.com/package/@pixelagent/cli) | `npx pixelagent setup` — configure MCP for Claude Code / Cursor / Codex / Gemini CLI |
| [`@pixelagent/shared`](https://www.npmjs.com/package/@pixelagent/shared) | Types and DOM utilities |

## Feedback

This is `0.1.x` beta — feedback shapes `0.2`. Please open an [issue](https://github.com/BryanOoh/pixelAgent/issues) for bugs, ideas, or framework support requests.

## License

MIT — see [LICENSE](./LICENSE).
