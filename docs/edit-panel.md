# Edit panel: v1 (tall sheet), v2 (rail + flyout) and the v3 rail draft

The Edit panel has had two layouts. Both are kept as git tags so either can be checked out or diffed. A third rail is a draft on a branch; see "v3 (draft)".

| | Tag | Commit | Layout |
|---|---|---|---|
| v1 | `edit-panel-v1` | `1563048` | One tall sheet with collapsible sections |
| v2 | `edit-panel-v2` | `dd84a0a` | Icon rail with one section in a flyout |

```bash
git checkout edit-panel-v1
```

```bash
git diff edit-panel-v1 edit-panel-v2 -- packages/pixelagent/src/edit packages/pixelagent/src/styles
```

There is no picture of v1 here; check out the tag to see it. v2 as it is on `main`:

![v2 on main at 0.1.40: grey rail and flyout, no indigo](edit-panel-v2-now.png)

## Why v2

Measured in the demo with a heading selected, v1 was 312 × 868 CSS px. It covered most of the viewport height, so the element being edited was often behind the panel. v2 is a 44 × 357 rail plus a 272 px wide flyout that is only as tall as the open section (485 px for Typography at the first v2 commit).

## v1: tall sheet

Source at the tag: `packages/pixelagent/src/edit/EditPanel.tsx` (295 lines), `EditSection.tsx`, `editSectionDefaults.ts`.

- One `GlassPanel`, top to bottom: header (six-dot grip + "Edit" title), element meta (selector, `file:line · styling`), a scroll area, a sticky footer.
- The scroll area renders all six sections (Targeting, Content, Typography, Layout, Fill, Border). Each `EditSection` holds its own `open` state and a chevron. `getDefaultOpenSectionsForTag` opens at most two per selection.
- Field labels sit above the fields ("Font family", "Font size (px)").
- Footer: Undo and Reset as text buttons, "N pending changes", Apply.
- With nothing selected: one line, "Click an element to edit its text and styles."

## v2: rail + flyout

Source: `packages/pixelagent/src/edit/EditPanel.tsx` (421 lines).

- **Rail** (always visible): drag handle, one icon button per section, divider, Undo, Reset, Apply. The Content button is hidden when the element has no editable text.
- **Flyout**: one section at a time. `activeSection` lives in `EditPanel`; clicking the active rail button closes the flyout. `EditSection` is now `{title, active, headerAction, children}` and renders nothing when inactive.
- **Flyout side**: opens to the left of the rail, and to the right when the rail is within 296 px of the left edge (`FLYOUT_WIDTH + 24`). Max height follows the rail's `y` through `--pa-edit-flyout-max`.
- **Default section**: the first entry of `getDefaultOpenSections`. Inside a heading (`closest('h1…h6')`) Typography comes before Content.
- **Change tracking on the rail**: a dot on each section that has a pending change (`sectionForProperty`), and a count badge on Apply. The "N pending changes" text is gone; the Apply result shows as a status chip under the rail.
- **Rows**: label on the left, field on the right, 30 px controls. Labels are shorter (Font, Size, Line, Color, Width, Radius).
- **Empty state**: a card, "Pick an element / Its text and styles open here / Esc to exit". Escape leaves Edit mode only when nothing is selected and nothing is pending. `EditPanel` takes a new required prop, `onDeactivate`.

### Later v2 changes

- Drag handle is a move-arrows icon (`MoveIcon`).
- Header: tag chip + label (`ui/ElementLabel.tsx`, shared with the annotate popover, session panel and hover label), file icon with `basename:line`, styling badge.
- Colour values read as hex (`#RRGGBB`, `#RRGGBB NN%`, `Transparent`); opacity reads as a percentage.
- Radii: panel 12, popover 10, control 8, field 6.
- Accent (0.1.40): white and grey, not indigo. The open rail button, a focused search field and an open colour field are grey; the accent only marks what is picked and what is pending. The selection on the page is a dark line with a light one along its outer side.
- Sections: Motion, Variables and Transform joined the rail, plus Match design. Fields sit in a two-column grid with the caption above the control.
- Glass: gradient rim and underglow, 15 px bevel lens, dispersion 0.6, a `dim` chrome for bright pages, chrome picked from the page background when the host sets no theme.

## v3: a rail that shows only what can be used now

Shipped in 0.1.41 (#69). The motion, the names toggle and the pointer light under "After 0.1.41" came later and are not released yet.

![The rail at rest, with a button under the pointer, with names shown, and with one change and the pointer on the flyout](edit-rail-v3.png)

### Why

On `main` (0.1.40) the rail holds 14 controls in a 44 × 502 px panel. With a heading selected and nothing changed, five of them cannot do anything useful: Undo, Reset and Apply are disabled, and Motion and Transform are empty. A disabled button is 0.28 opacity and an empty section 0.45 white, so the two read alike. The drag handle sat beside Targeting with no divider and was 28 px where every other button is 30 px.

### Grouping

- The divider sits under the drag handle. Targeting joins the other sections.
- Match design sits at the end of the sections, not with Undo and Reset.
- The drag handle is 30 px, on the same left and right edge as the buttons.
- An empty section is 0.55 white.

### The changes in 0.1.41

In `EditPanel.tsx`, `styles/pixelagent.css`, `shadow/Toolbar.tsx`, `hooks/useDraggable.ts` and `EditActionIcons.tsx`.

1. **The rail only navigates.** Undo, Reset and Apply left the rail. The bottom toolbar already showed Reset and Apply when something is pending; it now has Undo beside them (`EditToolbarApi.undo`, `canUndo`), and the group also shows while there is something to undo. Cmd+Z is unchanged.
2. **Changes is a rail row.** When something is pending, a divider and one more button close the rail: the count in the accent badge, named `Changes` when the rail shows names. It opens the Changes flyout like any section, and the sliding mark shows it as open.
3. **Empty sections sit after More.** A section that is empty for the selected element and has no pending change moves to the end, behind a chevron button (`More (2)` / `Less`). One opened by its digit shows there too. Nothing above the button ever moves, and digits keep their numbers, so the visible numbers can skip (1 to 6, then 8).
4. **Value in the tooltip.** The tooltip of Typography, Layout, Fill and Border adds the element's current value, read with `getComputedStyle` when the tooltip opens: `72px / 400`, `inline · 617 × 87`, `Transparent`, `0px · radius 0px` on the demo's hero heading.
5. **One sliding mark, one lit row.** The open-section background is a single element (`.pa-edit-rail-active`) moved with `translateY` over 180 ms. No other rail button is lit: More shows its state with the chevron's direction. A digit key moves the mark with no slide. `prefers-reduced-motion` turns the slide off.
6. **Names in the rail.** The rail widens from a 30 px column to 138 px (`.pa-edit-rail--wide`). Each control is a row of icon, name and, for a section, its digit. The names are CSS (`content: attr(data-label)`). On the right half of the screen the rail's `x` moves left by `RAIL_NAMES_WIDTH` (108 px) so its right edge stays put, and the flyout, which hangs off the rail, moves with it. With names shown, a tooltip that would only repeat the name does not open. In 0.1.41 the toggle was a row under the drag handle; see below for what replaced it.
7. **Small ones.** The pending dot has a dark ring so it reads on a white icon. The rail is `role="toolbar"` with a name. After a window resize a dragged panel keeps 8 px from the edge, as it does during a drag (`useDraggable`, shared with the toolbar and the other panels).

### Measured

Playwright Chromium, demo page, hero heading selected, 1440 × 900 and 1013 × 620.

| | main | draft |
|---|---|---|
| Rail at rest | 14 controls, 44 × 502 px | 11 controls, 44 × 393 px |
| With one change | same | 12 controls, 436 px; toolbar shows Undo, Reset, Apply (1) |
| Lit rows in the rail | open section, plus Apply | the open one only |
| Opening an empty section by digit | it was already in place | it appears after More; no button above moves |
| Left and right edge of every button | handle 1 px off | all equal, with and without names |
| Rail with names | n/a | 152 px wide, right edge at the same 1424 px as the 44 px rail |
| Window made 200 px narrower | not measured | panel ends 8 px from the edge |
| Scrolling areas at 1013 × 620 | none | none |

### Tried and dropped

- **Every button's name as a tooltip at once**, after resting on the rail for 900 ms. The ten names covered the right half of the open flyout. The names moved into the rail itself.
- **A finish panel under the rail** holding Undo, Reset and Apply. The toolbar already had Reset and Apply, so the highest-stakes action was in two places, and at 1013 × 620 the two overlapped.

### Review

An `impeccable` critique of the draft before changes 1, 2 and 7 (two independent passes, one design review and one detector plus browser measurements): 24 of 36 on Nielsen's heuristics; every rail button 30 × 30 or larger; focus outlines present; normal icon contrast 15:1 computed against the rail body. Its findings are what changes 1, 2, 3, 5 and 7 answer.

### After 0.1.41

- **The names toggle is a bead, not a row.** The `Show names` row sat among the sections and read as one of them. It is a 16 px round button where the divider under the drag handle meets the rail's inner edge (`.pa-edit-rail-fold`): it fills the 8 px gutter to the flyout without touching it, and its 24 px hit area reaches away from the rail's own buttons. The setting is kept above the panel (`usePixelAgentUi`), so it survives leaving Edit; it is not stored across a reload.
- **Widening and narrowing play.** The box changes width at once, because the glass would redraw its lens on every frame of a real resize. A clip on the panel opens ahead of the icons and closes behind them, and the bead and the flyout ride along by the same 108 px, so the visible edge is always where the content is. Rows follow each other from the top, 28 ms apart. A name comes forward from behind the glass (small, dim and out of focus, then sharp); an icon slides from the right end of its row to the left, dipping back in the first part of the slide and sharp at both ends. Icons cross on `cubic-bezier(0.32, 0.72, 0, 1)`, names and digits use `cubic-bezier(0.23, 1, 0.32, 1)`. Narrowing has its own keyframes: played in reverse the widening would start slowly. With reduced motion nothing plays.
- **Pull and push.** A rail button under the pointer comes forward (scale 1.06 and a soft shadow) and a press sends it back, as every glass button already did. In a row with its name only the icon comes forward. The open row stays put.
- **The open section's icon fills in.** Icons made of lines alone (Typography, Motion, Variables) have nothing to fill and get a heavier line.
- **A pointer light on glass panels.** Every `GlassPanel` has a soft light that follows the pointer (`GlassSurface light`): slate blue up and to the left, lavender on the pointer, pink down and to the right, a fine grain within 130 px, and the rim brightens where the pointer is close to it. It sits over the tint and under the content. Over a button it drops to 0.22 so the button's own hover is the one that reads. It is off without a hover pointer.
- **Fixed: the selection line reacted to a pointer on the overlay's own panels.** It joined and bowed by distance alone, also while the rail was dragged past the element. A pointer whose target is inside the overlay, and is not one of the marks drawn on the page, counts as away.

### Still open

- **Three Apply buttons can be on screen:** the toolbar's, and the one inside the Changes flyout while it is open. The flyout's was there before v3.
- **Undo is off for a newly picked element while the count still shows the other element's changes,** and nothing explains it. Older than v3.
- **A rail between 296 and 404 px from the left edge** crosses the point where the flyout changes side when it widens, and its icons jump once.
- **The three colours of the pointer light** are new to the overlay and appear nowhere else.

### Checked and not checked (v3)

- 0.1.41: typecheck, unit tests, e2e in Chromium, the rail's states at 1440 × 900 and 1013 × 620.
- After 0.1.41: the bead, the filled icon, the icon positions and the pointer light in Playwright Chromium, WebKit and Firefox on light and dark pages; widening and narrowing frame by frame in all three; reduced motion; the selection-line fix by an e2e test that fails without it.
- Not checked: real Safari, a touch screen, keyboard toggling in WebKit (Safari does not Tab to buttons by default), frame times while the light follows the pointer, how the motion feels in use.

## Checked and not checked (v1 and v2)

- Checked on `feat/edit-panel-rail`: typecheck, 66 unit tests, build; rail and flyout in Playwright Chromium, WebKit and Firefox.
- Not checked: real Safari and Chrome, viewports narrower than desktop, the status chip against a real MCP Apply, drag performance.
