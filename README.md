# PixelAgent

[![npm](https://img.shields.io/npm/v/pixelagent)](https://www.npmjs.com/package/pixelagent)
[![license](https://img.shields.io/npm/l/pixelagent)](./LICENSE)

Point at your running React app, change what you see, and your AI agent gets the exact diff.

PixelAgent is a toolbar you mount in development. You click any element on the real page, without registering controls for it first, then leave a note or change its type, spacing, colour and motion by hand, and it turns that into a precise instruction (selector, source file and line, old value, new value) for Claude Code, Codex, Cursor or Gemini CLI. It's one React component. There's no browser extension and no PixelAgent backend; the only server is the optional MCP one, and it runs on your machine.

![Edit mode on a running page: a paragraph is selected, the Typography section is open, and two changes wait on the Apply button](docs/readme/edit.webp)

[Live demo and video](https://bryangarage.dev/pixelagent) · [Install](#install) · [What you can do](#what-you-can-do) · [How Apply works](#how-apply-works) · [What it supports](#what-it-supports) · [Changelog](./CHANGELOG.md)

## Install

Open your project in Claude Code, Codex, Cursor or Gemini CLI and paste this:

```
Install PixelAgent in this project: run `npx pixelagent setup` and do every step it prints.
```

Setup registers the MCP server for those four agents, then prints the steps left for your framework. The agent does them and runs your build.

### By hand

```bash
npm install pixelagent
```

```tsx
import { PixelAgent } from 'pixelagent';

export default function App() {
  return (
    <>
      <YourApp />
      {process.env.NODE_ENV !== 'production' && <PixelAgent />}
    </>
  );
}
```

Start your dev server and the toolbar is at the bottom of the page. That much is enough to annotate, edit, and copy changes to your agent.

On Vite, two dev-server plugins let Apply write to your source files and tell PixelAgent which file and line each element comes from. React 19 needs the source plugin for that, because it no longer carries the debug info React 18 did.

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

`pixelagentSourcePlugin` has to come before `react()`. Both plugins run in the dev server only.

## What you can do

### Annotate

Click **Annotate**, click an element, type a note, **Add**. Copy the session and paste it into your agent's chat. Each note carries the element's selector and source location, so the agent doesn't have to guess which heading you meant.

![An annotation popover on a paragraph, with the element's text quoted above the note field](docs/readme/annotate.webp)

### Edit on the page

Click **Edit**, then an element. The page itself becomes the editor:

- Padding, margin and gap show as bands you drag; they snap to the page's spacing tokens.
- Resize handles write whichever property the layout already uses: `flex-basis`, `max-width`, `min-height`, or plain `width` and `height`.
- A grid item resizes by whole tracks, and a cropped picture's focal point moves when you drag the picture.
- Hold `\` to see the page without your changes.

The panel next to it has the fields: Typography, Layout, Fill, Border, Variables (the custom properties the element reads), and Targeting, which can hold a hover, focus or active state on screen while you style it. **Match design** takes a layer's CSS pasted from a design tool and lists what differs from the element.

The button beside Color lists the page's colour tokens by name. Pick one and Apply writes `var(--token)` instead of a hex value. You can also change a token's own value there, which moves every element that uses it, or save the current colour as a new token.

`+` on the toolbar freezes what you have so far as a version and carries on in a copy, so you can flip between attempts on the live page before applying one.

### Motion

Duration, delay and easing for every CSS transition and animation on the element, with a curve editor, a one-number spring, and a replay at 25% or 5% speed for watching what a 120ms transition really does.

![The Motion section open on a button, showing duration, delay and an ease-out curve](docs/readme/motion.webp)

### 3D objects

In a react-three-fiber canvas, Edit selects an object in the scene. Drag it to turn it, drag a corner to scale it, or type position, rotation and scale; Apply writes the axes you changed as JSX props.

![Three floppy disks in a 3D scene. The middle one is selected and has been turned, and the panel shows its position, rotation and scale](docs/readme/3d.webp)

### Check

**Lint** lists colours and lengths that sit close to one of the page's tokens without using it, with a Fix button on each. **Stress** makes the page's text 40% longer, or double, and lists what overflows.

![Check mode listing values that are close to a design token, each with a Fix button](docs/readme/lint.webp)

## How Apply works

Edits are previews on the live DOM until you apply them. The count on the Apply button opens the list of pending changes, each with its old and new value.

![The Changes list showing font-size 18px to 22px and font-weight 400 to 500, above an Apply 2 changes button](docs/readme/changes.webp)

What Apply does next depends on the setup:

| Setup | Apply |
|---|---|
| Vite with the two plugins | Writes the change to your source file, then compares the page's computed styles with what you asked for and tells you if they differ. |
| Anything else | Copies the changes to the clipboard. Paste them into your agent; the MCP server from `npx pixelagent setup` gives it tools to patch the right line. |

Either way the change is a small patch to the declared properties, never a regenerated file. PixelAgent writes Tailwind utilities, CSS Modules rules, global stylesheet rules, inline styles, and JSX props for 3D objects, depending on how the element is styled. When it can't write something, the status says how many it applied and how many it copied for your agent (`Applied 1. Copied 1 for your agent`), and a panel gives the reason for each.

A global stylesheet rule has to be in `src/app.css`, `src/index.css`, `src/styles.css`, `app/globals.css` or somewhere under `packages/` for Apply to find it. A rule in any other file ends up in that panel, ready to copy.

The dev-server endpoint that writes files accepts requests only from your own computer and from a page that dev server served.

## Preview handoff

For a reviewer who doesn't have the repository. A designer or PM opens a preview deployment mounted with `<PixelAgent handoff />`, edits the page, and clicks **Copy handoff**. The developer gives that text to their agent, which applies it with the `apply_handoff` MCP tool and can build a pull request description from it. In this mode reviewers can also drag items in a flex or grid row to reorder them.

Setup, limits and the pull request flow are in [docs/preview-handoff.md](docs/preview-handoff.md).

## Project rules

Before applying anything, the agent is told to read `DESIGN.md` at the project root and `.pixelagent/rules.md`, if they exist. Write plain instructions there ("always use our spacing tokens"). If a rule conflicts with a value you applied, the agent is told to stop and ask.

## What it supports

- React 17 or later. On React 19, file and line come from the Vite source plugin.
- Vite gets everything. In Next.js the toolbar, Annotate and Edit work, but there's no Next.js source plugin yet, so elements show no file and line and Apply copies to the clipboard. Up to 0.1.34, a fresh Next.js app also logs a hydration mismatch in the dev console; the toolbar still works.
- Tailwind, CSS Modules, global CSS and inline styles.
- The toolbar and the on-page handles haven't been checked in Safari itself or on a touch device.

## Packages

| Package | What it is |
|---|---|
| [`pixelagent`](https://www.npmjs.com/package/pixelagent) | The React component |
| [`@pixelagent/mcp`](https://www.npmjs.com/package/@pixelagent/mcp) | Local MCP server and the two Vite plugins |
| [`@pixelagent/cli`](https://www.npmjs.com/package/@pixelagent/cli) | `npx pixelagent setup` |
| [`@pixelagent/shared`](https://www.npmjs.com/package/@pixelagent/shared) | Types and DOM utilities the others share |

## Develop

```bash
git clone https://github.com/BryanOoh/pixelAgent.git && cd pixelAgent
npm install
npm run build
npm run dev    # demo at http://localhost:5173
npm test
```

[CONTRIBUTING.md](./CONTRIBUTING.md) has the conventions, [CHANGELOG.md](./CHANGELOG.md) has every release, and [SECURITY.md](./SECURITY.md) says what runs where.

PixelAgent is a `0.1.x` beta. Bugs, ideas and framework requests go in [issues](https://github.com/BryanOoh/pixelAgent/issues).

## License

MIT. See [LICENSE](./LICENSE).

Made by [Bryan Oh](https://bryangarage.dev).
