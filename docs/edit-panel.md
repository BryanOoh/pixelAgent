# Edit panel: v1 (tall sheet) and v2 (rail + flyout)

The Edit panel has had two layouts. Both are kept as git tags so either can be checked out or diffed.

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

![v1 on the left, the first v2 commit on the right](edit-panel-v1-v2.png)

The right half of the picture is the first v2 commit (`655b83a`). The drag handle, colour labels, header and glass changed after it; see "Later v2 changes".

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
- Glass: gradient rim and underglow, 15 px bevel lens, dispersion 0.6, a `dim` chrome for bright pages, chrome picked from the page background when the host sets no theme.

## Checked and not checked

- Checked on `feat/edit-panel-rail`: typecheck, 66 unit tests, build; rail and flyout in Playwright Chromium, WebKit and Firefox.
- Not checked: real Safari and Chrome, viewports narrower than desktop, the status chip against a real MCP Apply, drag performance.
