# Changelog

All notable changes to this project will be documented in this file.

## [Unreleased]

Merged after 0.1.30 was published; not in the 0.1.30 package on npm.

### Added

- **Review before Apply.** The count on the Apply button is a button. It opens
  a Changes flyout that lists every pending change by element and state as
  property, old value and new value, lists pending reorders, and ends in a
  labelled Apply button. Apply on the rail still applies in one click.
- Escape with unapplied changes shows "N unapplied · Apply or Reset" in the
  status chip. Before, it did nothing once the flyout was closed.
- An element with no source file says "No source · Apply copies" in the flyout
  header. Before, only the Apply tooltip said so.

### Changed

- Text that was 9–10px is 11px: field labels, hints, key hints, the annotate
  popover's context label and hint, and the session panel's subtitle, meta line
  and badge.
- Border rows read Style, Width, Color, Radius.

### Fixed

- Typing a bare number above 1 into Opacity is read as a percentage (80 is
  0.8, capped at 1). It was stored as `opacity: 80`, which the browser clamps
  to 1, so the page did not change.
- The colour field button is named for assistive tech as `Color: #FFFFFF`
  instead of the raw computed colour.

## [0.1.30] - 2026-12-26

### Added

- **Preview handoff.** `<PixelAgent handoff />` is for reviewers who do not
  have the repository. Apply becomes **Copy handoff**: every pending edit and
  note goes to the clipboard as one bundle (markdown plus JSON) and the edits
  stay on the page. The developer's agent applies it with the new
  `apply_handoff` MCP tool, which checks every target line first and restores a
  source file if one of its edits fails. The source plugin takes `build: true`
  to run in a preview build and `commit` to stamp the bundle. See
  "Preview handoff" in the README.
- **Drag to reorder, in handoff mode.** Select an item in a flex or grid row,
  or anything inside it, then drag any item in that row or the handle on the
  outline. The page previews the new order with CSS `order` only; no element is
  moved. Arrow keys move the item from the handle, Escape cancels a drag, and
  Undo takes back one drag at a time. The handoff lists the new order per item
  under `reorders`. `apply_handoff` does not apply it: it is an instruction for
  the developer's agent, and `npx pixelagent setup` tells the agent what to do
  with it.
- **Reorder for components that draw their own items** (canvas, WebGL). A
  component opts in with DOM events on its root element and no import:
  `data-pa-items`, `pixelagent:hit` and `pixelagent:reorder`, plus optionally
  `pixelagent:rects` (with `points` for an item that is not a box) and
  `pixelagent:scroll`, which turns a carousel while an item is held at its
  edge. The README and the agent prompt describe the events.

### Changed

- In Edit mode the element under the pointer, the selection and other
  instances are outlined with different weights. A selected canvas item is
  labelled with its position and name (`5. photo.jpg`).

### Known limits

- Reorder needs a flex or grid parent. Layouts that position items with
  transforms or absolute coordinates (masonry, virtualised lists) do not
  respond to CSS `order`.
- Touch was checked with browser emulation only, not on a device.

## [0.1.29] - 2026-12-23

### Changed

- **Edit panel is now an icon rail with a flyout.** The tall sheet (312 × 868
  CSS px in the demo with a heading selected) is replaced by a 44 px rail —
  drag handle, one button per section, Undo, Reset, Apply — and a 272 px flyout
  that shows one section at a time. The flyout opens on whichever side of the
  rail has room. See `docs/edit-panel.md`; the old layout is kept at the
  `edit-panel-v1` tag.
- Rail buttons show a dot on each section with a pending change, and Apply
  shows the pending count.
- Rows put the label on the left and the field on the right, with shorter
  labels and 30 px controls. Colours read as hex (`#RRGGBB`, `#RRGGBB NN%`,
  `Transparent`); opacity reads as a percentage.
- Panel header shows a tag chip, the element label, `file:line` and the styling
  system. The annotate popover, session panel and hover label use the same
  element label.
- Inside a heading, Typography opens before Content.
- Glass: gradient rim with an underglow, a 15 px bevel lens in place of the
  whole-surface pull, stronger colour dispersion at the rim, and a press
  highlight that follows the pointer. Radii are 12 (panel), 10 (popover),
  8 (control), 6 (field).

### Added

- Empty state card in the Edit flyout.
- **Esc** steps back one level in Edit mode: it blurs a field, closes the
  flyout, clears the selection, then leaves Edit mode. With unapplied changes it
  stops after closing the flyout, so nothing is dropped.
- Digits **1**–**6** switch the Edit sections while an element is selected. The
  number shows in each rail button's tooltip.
- The Edit flyout slides out of the rail when it opens (140 ms; opacity only
  with reduced motion; none when opened from the keyboard).
- Rail buttons show their name right away on hover or keyboard focus, in place
  of the browser's delayed tooltip, and also when disabled.
- The Edit flyout drops below (or above) the selected element when it would
  otherwise cover it, such as on a phone-width screen.
- Keyboard focus ring on every PixelAgent button (rail, toolbar, segmented
  controls, pickers). Only text fields showed focus before.
- Toolbar chrome follows the page: a darker chrome on bright pages and a scrim
  behind text over bright elements. When the host sets no theme, the chrome is
  picked from the page background.

### Fixed

- The selected element in Edit mode is outlined without a tint over it, so the
  colours being edited show as they are.
- The selection ring follows an element whose size changes without a resize
  event: an inline element after its font size is edited, or after a font
  loads.
- Session panel: the edit icon matches the other icons, rows show the file name
  instead of the full path, and the header actions line up with the title.
- Safari/Firefox (WebGL glass): panels no longer refract their own text, the
  flyout keeps the right backdrop while the rail is dragged, the frost blur
  works in WebKit, and vertical refraction bends the same way as in Chromium.
- Numeric fields can be typed into: the field keeps focus while a value is
  typed, and a bare number commits as px (line-height stays unitless).
- A this-instance edit no longer changes other elements that share the class;
  Apply asks for an inline write on the element's own JSX line. Known limit:
  elements rendered from one `.map()` share that line, so they still change
  together.
- The apply-endpoint probe no longer logs two 405 errors on page load.
- Panel text and the drag handles meet WCAG AA (4.5:1 for text) when a panel
  sits over bright page content: secondary text is brighter on dark pages, and
  the styling badge and both drag handles use the text tokens.

## [0.1.25] - 2026-06-06

### Added

- **Color token picker** on the Edit panel's Color fields. A swatches icon next
  to **Text color** (Typography), **Fill / Background** (Fill), and **Border
  color** (Border) opens a searchable popover of the page's color design tokens
  (any CSS custom property whose value is a color), each rendered as a swatch +
  name + value. Selecting one applies it; the active color is auto-highlighted.
  Mirrors the Text styles picker and hides itself when no color tokens exist.

## [0.1.24] - 2026-05-29

### Added

- **Element-type-aware section auto-open** in the Edit panel. Selecting an
  element now expands only the sections that matter for its type (at most two)
  instead of opening everything: editable text → Content + Typography;
  headings, links, list items and other text tags → Typography; buttons and
  form controls → Layout + Typography; images / SVG / other media → Layout;
  containers → Layout plus Border or Fill when a visible stroke or background is
  present; `<hr>` → Border. Targeting stays collapsed — it is meta, not visual
  styling.

### Changed

- `EditSection` now defaults to collapsed; the Edit panel decides which sections
  open per selected element (see above).

### Fixed

- Section auto-open no longer reflects the *previously* selected element. The
  defaults are derived from the element selected on the current render (reading
  the live DOM directly) rather than from the panel's `textKind` / `values`
  state, which arrives a render late — so a bordered container now reliably
  opens Layout + Border regardless of what was selected before it.

## [0.1.23] - 2026-05-28

### Added

- **Text styles picker** in the Edit panel's Typography section. A "styles
  library" icon button opens a searchable popover of typography presets
  (Figma-style), each applying `font-size` / `line-height` / `font-weight` as a
  single batched edit. Presets are derived live from the page's own CSS custom
  properties — Tailwind v4 `--text-<key>` (+ `--text-<key>--line-height` /
  `--text-<key>--font-weight`) and the semantic `--font-size-<key>` /
  `--leading-<key>` conventions — so the list reflects the project's real type
  scale. When no type tokens are found, the control hides itself.
- **Drag-to-adjust (scrub)** on numeric Edit fields — drag a field's label
  horizontally to change its value, Figma-style.

### Changed

- Edit panel section headers refreshed: rounded SVG accordion chevron (down when
  collapsed, up when open) and support for an icon action between the section
  title and the chevron.
- Hardened the MCP CSS patchers (`css-modules` and `global-css`) with expanded
  test coverage.

## [0.1.22] - 2026-05-28

### Changed

- `pixelagent` now injects its toolbar stylesheet automatically on import — the
  CSS ships inlined in the JS bundle and is added to `document.head` at runtime
  (the UI portals into the light DOM, so a global `<style>` is what reaches it).
  Consumers no longer need `import 'pixelagent/style.css'`.

### Removed

- The `pixelagent/style.css` package export — the stylesheet is now bundled into
  the component, so no separate CSS file is published. **Breaking:** setups that
  still `import 'pixelagent/style.css'` must drop that line.

## [0.1.21] - 2026-05-28

### Fixed

- Toolbar settings (gear) icon no longer renders distorted/off-center —
  replaced the malformed path with a clean, symmetric gear.

## [0.1.20] - 2026-05-28

### Changed

- `pixelagent` (the React component) no longer bundles `@pixelagent/cli`. Its
  only runtime dependency is now `@pixelagent/shared`, so annotate-only installs
  no longer pull the MCP server or Babel toolchain into `node_modules`.
  `npx pixelagent setup` still works — the bin shim fetches the CLI on demand
  via `npx`.
- `npx pixelagent setup` now writes an MCP server config that launches
  `@pixelagent/mcp` via `npx` instead of a hardcoded `node <path>`, removing a
  fragile path into `node_modules`. `@pixelagent/cli` no longer depends on
  `@pixelagent/mcp`.

## [0.1.19] - 2026-05-27

### Changed

- Edit panel now reflects existing `:state` (hover/focus/etc.) CSS rules when opened.

## [0.1.18] - 2026-05-27

### Fixed

- Edit panel no longer renders empty on element selection (0.1.17 regression).

## [0.1.17] - 2026-05-27

### Changed

- Reset panel values when switching the edited state.

## [0.1.16] - 2026-05-27

### Added

- Runtime state styles so hover/focus edits survive in production demos.

## [0.1.15] - 2026-05-27

### Fixed

- Unique sidecar classes plus `!important` so hover styles actually win.

## [0.1.14] - 2026-05-27

### Changed

- Apply now uses explicit HMR updates instead of a full page reload.

## [0.1.13] - 2026-05-27

### Fixed

- Per-state pending edits so hover edits no longer bleed into the normal state.

## [0.1.12] - 2026-05-27

### Fixed

- Force a full reload after an Apply touches a sidecar file.

## [0.1.11] - 2026-05-27

### Changed

- Revert local preview overrides after a successful Apply.

## [0.1.10] - 2026-05-26

### Fixed

- Re-Apply on inline + state no longer mis-routes to global CSS.

## [0.1.9] - 2026-05-26

### Added

- Inline + state editing via sidecar CSS.

## [0.1.8] - 2026-05-26

### Fixed

- Guard the inline + non-normal state path.

## [0.1.7] - 2026-05-26

### Changed

- Persist pending edits across element switches.

## [0.1.6] - 2026-05-26

### Added

- Auto-inject `style={}` and binary (success/error) Apply feedback.

## [0.1.5] - 2026-05-26

### Added

- Wire Apply → MCP Vite plugin endpoint.

## [0.1.4] - 2026-05-26

### Added

- Display dropdown and Spacing pair / 4-side toggle in the Edit panel.

## [0.1.3] - 2026-05-26

### Added

- `@pixelagent/mcp/source-plugin` — dev-only Vite plugin that injects
  `data-pa-src="relative/path.tsx:line"` on every JSX opening element.
  Enables source resolution for Apply payloads on React 19 (which removed
  fiber `_debugSource`), and is the new primary path on React 18 as well.

### Changed

- `readReactSource` now reads `data-pa-src` first and falls back to
  `_debugSource` → `_debugOwner.type.name`. React 18 setups without the
  plugin continue to work via the fiber path.
- Edit panel Apply button now enables on pending-changes alone; when the
  source file is unknown the button shows a tooltip explaining the
  clipboard-only fallback.
- Apply status text in the Edit footer is color-coded (success / error).

## [0.1.2] - 2026-05-25

### Fixed

- Skip `__`-prefixed framework wrappers during source resolution.

## [0.1.1] - 2026-05-25

### Fixed

- Component-name fallback for minified builds.

## [0.1.0] - 2026-05-25

### Added

- `pixelagent` React component (Shadow DOM toolbar, annotate mode, CSS edit panel)
- `@pixelagent/mcp` local MCP server (`apply_visual_diff`, `resolve_element`, `get_design_tokens`)
- `@pixelagent/cli` and `npx pixelagent setup` via the main package bin shim
- `@pixelagent/shared` types and DOM utilities
