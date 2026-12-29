# Preview handoff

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

## From handoff to pull request

PixelAgent itself never commits, pushes or opens a pull request, and the reviewer never opens one. When the developer asks for a PR, their agent uses its own git tools and follows the skill prompt that `npx pixelagent setup` writes:

- One branch, one commit, holding only what `apply_handoff` changed and the reorders the agent made from the handoff.
- The PR body comes from the `handoff_pr_body` MCP tool. It is built from the handoff and the apply results: how many edits applied, each applied edit by source file with its before and after values, the stylesheet when the change was written there, and any warning the patcher raised, each edit that was not applied with its error, each reorder with its old and new order and whether the agent says it made it in this PR, and the reviewer's notes. The tool reads and writes no files.
- The agent shows the developer the diff and the body and waits for a go-ahead before it pushes.
- No PR when nothing changed: every edit failed and no reorder was made.

## Project rules

Before applying a payload or a handoff, the agent is told to read `DESIGN.md` at the project root and then `.pixelagent/rules.md`, if they exist. Write them as plain instructions ("always use our spacing tokens"); there is no format. If a rule conflicts with a value in the handoff, the agent is told to stop and ask the developer instead of changing the value.

Limits:

- Vite only. There is no Next.js source plugin yet.
- `build: true` ships relative source paths in the bundle. Anyone who can open the preview can read them.
- A handoff copied in Annotate mode carries notes only. Pending edits live in the Edit panel; copy from there to include both.
- Without `commit`, the agent is told to stop and ask before patching.
- A handoff is text from someone else. `apply_handoff` rejects style values that could write code and files that are not `.tsx`/`.jsx`, but a text edit replaces matching text anywhere in the file. Read the diff before you commit.
- A line that opens two elements (`<li><a>`) can only be edited through its first element; edits to the second are refused.
