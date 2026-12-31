# Changelog

All notable changes to this project will be documented in this file.

## [Unreleased]

## [0.1.43] - 2026-12-31

### Added

- Stress can test one component: click a card, a nav bar, a form or a button on
  the page, and only its text is stretched, to double at first. What it breaks
  around it is listed too. Wider takes in the box around it, Whole page goes
  back to the page, and Escape lets the pick go. While Stress is open, hold
  Option (Alt) to click the page itself.
- Stress can pick a component from the keyboard: Tab to a control on the page
  and press Enter. The component it is in is outlined while it has focus.
- Next.js gets file and line, and Apply writes to source there: a loader
  (`@pixelagent/mcp/next-loader`) and a dev-only route handler
  (`@pixelagent/mcp/next-route`). `npx pixelagent setup` prints both.
- For a plain three.js object the panel and the copied text name the variable
  and line that made it. Apply copies these changes for your agent.

### Changed

- The Check panel matches the Notes panel. Its title carries the number of
  findings, each finding is a card, Fix is the button Copy is on a note, and
  Apply sits across the bottom. It has a close button, and Escape closes it.
- Check is labelled Beta in its title: it can miss issues or list ones that
  are fine.
- A Lint row for siblings that disagree names the element.
- The icon at the start of a Check row says what the finding is about, with the
  Edit panel's icons: text or layout in Stress, and the section the property
  belongs to in Lint, where it replaces the difference in pixels.
- A Command or Ctrl drag moves a 3D object that stands on or hangs on something
  along that surface, up to its edge, instead of pushing it through.
- Annotate speaks the Edit panel's visual language. The panel that lists your
  notes is titled Notes. Each note is a card: its number (the one on the page),
  the element, Copy, edit and remove, the note, then the file and the element's
  text. Copy all sits across the bottom.
- The note popover has Cancel and Add only. Add & next is gone: it did the same
  as Add outside Multi. Cmd+Enter and Escape still work and are named in the
  buttons' tooltips. Its field grows with the note.
- Click, Area and Multi are tabs in the toolbar with the sliding mark of the
  mode tabs, instead of a menu. The button that opens the note for several
  picked elements reads `Note (2)`.
- Escape in the note popover or while editing a note no longer closes the
  session panel as well.
- The numbered marks Annotate leaves on the page are dark with a light edge,
  like the selection line, instead of indigo. Clicking one opens the session
  panel again after it was closed.
- Editing a note keeps its number and element in view, and Cmd+Enter saves it.
  Copy on a row reports in place, and focus stays on the control you used or
  moves to the next one.
- Several picked elements are called elements, not instances.

- The `pixelagent` package no longer ships source maps, so the install is
  about a third of the size (578 kB to 206 kB packed).

### Fixed

- Check names a box that has no id, class or text of its own by the React
  component it is in, instead of a bare `div`.
- Wider, Whole page and Run again in Check are 24px tall, up from 19px.
- A finding that covers several elements in Stress is marked as noted only when
  a note covers all of them, not just the first.
- Check names an element the same way in its rows and in the label on the
  page. The label used the React component's name, so a row called
  `h3.sb-title` was outlined as `Tile`.
- Stress lists a box that already ran over in one direction and now runs over
  in the other. Before, a card that cuts its art off below by design was
  reported as fine while its text was cut off at the side.
- The cards in Notes keep the width of Copy all when the list has a scrollbar.
- Adding a note from the Check list with the keyboard keeps focus on that
  row. It used to jump to the page.
- The note field takes focus when the popover opens from a click, so you can
  type at once.
- The note popover opens above the notes panel instead of under it.
- The note field's placeholder is readable on light pages in Chrome.
- Stress names each row by the element itself (`h1.oc-title`), not by the
  React component it is in, which gave every row of one component the same
  name.
- Stress lists a text once where a copy hidden from assistive technology
  overflows by the same amount.
- Stress puts the boxes that share a name and overflow the same way in one
  row, with how many there are and the range they run over (`2–3px`). The row
  highlights all of them and its note covers all of them. Before, a list of
  line numbers gave one row each.
- Lint no longer calls a length close to a token when it is more than a fifth
  of the token away (6px beside a 4px token) or midway between two tokens
  (10px between 8px and 12px), and holds a colour to a token only where the
  token's name fits the property: a `--border` token is not suggested for a
  background, nor a `--bg` token for text.
- The colour picker's Hex field can be typed in: it no longer resets after each
  character. Three digits work too, on Enter or on leaving the field.
- An edit limited to one width keeps to that width when it is written to a
  theme or to a CSS variable. Both used to change every width. The Variables
  section shows the value in effect at the current width.
- Apply no longer says "Apply failed" when copying is all it can do: with no
  apply endpoint, or for a 3D object that is not written in JSX.
- The Lights tab opens on a light that is on the map, not on a hemisphere
  light, and a hemisphere light no longer shows Angle, Height and Distance.
- Light handles that sit on one spot of the canvas can each be reached: the
  chosen one is drawn on top, and pressing it again chooses the next one
  there. A handle with no other under it still switches its light off or on.
- The MCP tools accept changes to 3D objects. `apply_visual_diff` and
  `apply_handoff` used to refuse them.
- The tooltip on a 3D object's Position says that a Command or Ctrl drag moves
  the object.
- The text Apply copies for a light with no name of its own and no source
  line says where the source put the light and names its nearest named parent
  (`light "PointLight 2" at [-0.5, 1.3, 0.5]`), so a numbered light can be
  found in the code when only its colour or strength changed.
- Apply adds to a `style` object whose values are template literals
  (`` left: `${x}%` ``) instead of writing a second `style` attribute, which
  dropped the first one. A `style` it cannot edit safely, such as
  `style={someObject}`, is left as it is and reported as not written.

## [0.1.42] - 2026-12-30

### Added

- Edit on a picked 3D object has a Material tab and a Lights tab beside the
  object's position, rotation and scale. Lights are placed on a map seen from
  above, or by Angle, Height and Distance, and each light has a handle on the
  canvas. Lights with no name are numbered so they can be told apart.
- A plain three.js object, without react-three-fiber, can be picked in Edit,
  moved along one axis by its arrows, turned by dragging, and scaled.
- Glass panels have a soft light that follows the pointer: three colours
  around it, a fine grain, and a rim that brightens where the pointer is
  close. Over a button it steps back so the button's own hover reads.

### Changed

- The button that shows the Edit rail's names is a small round one on the
  rail's inner edge, under the drag handle, not a row among the sections. The
  setting is kept when you leave Edit and come back.
- Widening and narrowing the rail plays: the panel grows and shrinks with its
  icons, rows follow each other from the top, and names come into focus.
  Nothing plays with reduced motion.
- A rail button under the pointer comes forward a little, and the open
  section's icon is filled.

### Fixed

- The line around the selected element no longer joins and bows while the
  pointer is on a panel or the toolbar in front of it, or while one is dragged
  past it. It follows the pointer on the page only.

## [0.1.41] - 2026-12-30

### Added

- Annotate mode can point at a 3D object in any three.js scene, with or
  without react-three-fiber, and the copied note names the object, its
  position, rotation and scale, and its box on screen. Clicking the same spot
  again steps to the object behind.

### Changed

- A grid item in Edit has the same eight handles as any other selected
  element, not one at its bottom right corner. They snap to the grid's tracks.
  The right and bottom sides change the span. The left and top sides move the
  line the item starts on and write that line for both axes
  (`grid-column: 2 / span 1`), so the item stops being auto-placed and the
  others flow around it. An item that already names its start line and a span
  can be resized too. While something inside the item is selected, the item
  shows its four corner handles only.
- Apply on a Tailwind element writes a placement with a start line as one
  class (`col-[2_/_span_3]`) and removes a `col-start-*` or `row-start-*`
  class it replaces.
- The Edit rail only moves between sections. Undo, Reset and Apply are in the
  toolbar, which gains Undo; pending changes are one row at the end of the
  rail. Sections that are empty for the selected element sit behind a More
  button, so the rail is shorter and its buttons do not move. A button under
  the drag handle widens the rail to show each control's name and digit. A
  section's tooltip adds its current value, and the mark for the open section
  slides between rows.
- A dragged panel keeps 8px from the window edge after the window is resized.

### Fixed

- The Transform section reads an object placed by its own matrix from that
  matrix, not from its unused position, rotation and scale.
- Selecting an element again after resizing it in the grid shows its current
  Width and Height, not the ones from before the edit.
- The version pictures are no longer empty for an element that an edit has
  moved on the page. An edit that only moves an element no longer shows as a
  shift in its picture.

## [0.1.40] - 2026-12-30

### Changed

- The open section's button in the Edit rail, a focused colour or token search
  field, an open colour field and the Fix button in Check are grey, not the
  accent colour. The accent now only marks what is picked and what is pending.
- The line around the selected element in Edit is a dark line with a light
  one along its outer side, so it reads as one line on any page. At rest it is
  four corner marks over a faint full outline, with the corner handles shown;
  as the pointer comes near the marks join into a full line and the side
  handles show, and the side nearest the pointer bows towards it like a pulled
  string. With reduced motion, or on a touch screen, it is a plain full line
  with every handle shown.
- The hover highlight is a line with no fill, lighter than a selection.
- The accent colour is white and grey, not indigo. Marks drawn on the page
  (the hover and Annotate highlights, the area selection, a picked 3D object's
  outline) use the same dark and light pair as the Edit selection, so they
  show on light and dark pages alike.

## [0.1.39] - 2026-12-28

### Fixed

- Undo, Reset and switching versions bring back the value in the Variables
  fields and in the colour token list too, not only on the page.
- An edited variable is no longer marked as one Apply cannot write after
  leaving the Variables section and coming back.
- Reset is available when the only change is a variable or a colour token.

## [0.1.38] - 2026-12-28

### Fixed

- Safari and Firefox: the glass comes in sooner after a page loads, with less
  stutter. The snapshot behind it covers the page down to twice the depth of
  the fold instead of all of it, and is taken again only once scrolling stops.
- Safari and Firefox: the glass appears on pages with lazy images further down.
  Before, the snapshot waited up to 30 seconds for them.
- A version's picture no longer waits for such images either, in any browser.
- Safari and Firefox: the picture of a version with many images takes a
  fraction of a second instead of about two.

## [0.1.37] - 2026-12-28

### Fixed

- Safari and Firefox: the glass appears on pages with many images and
  backgrounds. Before, the page snapshot behind it was redrawn once per image,
  so on such a page the glass never came and the panel stayed slow.
- Safari and Firefox: opening a section or scrolling reuses that snapshot
  instead of taking the whole page again.
- One drag is one undo step. Before, Undo after dragging a value went back a
  single step of the drag.

## [0.1.36] - 2026-12-28

### Fixed

- Apply finds a global CSS rule in any stylesheet of the project, such as
  `src/Hero.css`. Before, it only looked in a few fixed files and `packages/`.
  When several stylesheets define the class, the one the component imports wins.

## [0.1.35] - 2026-12-28

### Changed

- The README is rewritten, and each package has its own, so npm shows one.

### Fixed

- Next.js no longer logs "Hydration failed" on a page with PixelAgent. The
  overlay renders nothing on the server and mounts after hydration.
- A production build that guards `<PixelAgent />` behind a development check no
  longer ships it. Before, the package stayed in the bundle and added its
  stylesheet to the production page; in a fresh Vite app that was 74 kB of
  JavaScript.

## [0.1.34] - 2026-12-28

### Added

- **Colour tokens by name.** Picking a token beside Color applies
  `var(--token)` instead of its hex value; with Tailwind it is written as
  `text-[color:var(--token)]`, and the same for `bg` and `border`.
- **Edit a colour token's value** from the list. Every element that uses the
  token follows on the page, and Apply rewrites that one declaration. The new
  value is written as hex, whatever format the source used.
- **Save a colour as a new token.** Name it at the end of the list; Apply adds
  it to the rule that defines the first colour token it can write. Tokens Apply
  cannot write, such as those in Tailwind's `@layer theme`, have no edit action.
- Tokens written as `hsl()`, `oklch()` or space-separated `rgb()` are listed.

### Changed

- **Version pictures show the element itself.** A large element is cropped to
  fill the slot instead of shrinking to a sliver, the frame takes the colour
  behind the element, and a WebGL canvas is no longer blank. The preview is
  wider.
- Other versions' pictures are no longer dimmed, and the current version's
  delete mark shows only on hover or keyboard focus (always on touch).

### Fixed

- Apply on a 3D object writes only the axes that changed. Before, turning one
  axis also rewrote the others with rounded values, such as `-0.08` to
  `-0.0803`.

## [0.1.33] - 2026-12-28

### Added

- **Versions.** Edit mode can hold several sets of unapplied changes. `+` on
  the toolbar freezes the changes so far and continues in a copy; clicking a
  slot puts that version on the page. Apply writes the version on the page and
  drops the others. Reset and Undo work inside the current version. Reorders
  and Check fixes are shared by all versions, and versions do not survive a
  reload.
- **3D objects.** Edit mode can pick a react-three-fiber object inside a canvas
  and change its position, rotation and scale: drag the object to turn it, drag
  a corner to scale it, double-click to go inside a group. The new Transform
  section has the same values as fields, a turn knob on Rotation and a
  proportions lock on Scale. Apply writes them as JSX props
  (`rotation={[0, 0.52, 0]}`); a prop already set from anything but numbers is
  left alone and reported as not written. Payloads have a new `stylingSystem`
  value, `jsx-props`.
- **Weight field in Typography.** Drag the label or use the arrow keys to move
  from 100 to 900 in steps of 100, or type any value. Bold lights at 600 and up.
- **Letter spacing field in Typography**, in steps of 0.1px. With Tailwind it
  is written as `[letter-spacing:…]`, not as a `tracking-*` utility.
- **Motion: Preview speed.** A button beside Replay plays the element's
  transitions and animations at 100%, 25% or 5%. Nothing is added to the
  pending changes.
- **Motion: spring easing.** One number, Bounce, and a preview of the curve.
  Apply writes it as `linear(...)`, which needs Chrome or Edge 113, Firefox 112
  or Safari 17.2.
- **Apply says what it could not write.** The status gives the count
  (`Applied 1. Copied 1 for your agent`), a panel lists the unwritten changes
  with the reason and the source line, and those changes are copied for the
  agent and stay pending on the page.

### Changed

- Every Edit section uses one layout: two columns, with the caption above each
  control. Padding's and Margin's per-side toggle sits beside the caption.
- With more than one version, the Apply buttons name the version they write and
  the ones they discard.
- While the Motion section is open, the selected element shows only its
  outline. The size handles, spacing bands and move controls come back when
  Motion closes.
- When Apply has nowhere to write, it copies the changes in the handoff format
  instead of the payload JSON.

### Fixed

- **The dev server's Apply endpoint accepts requests only from this computer
  and from a page this dev server served.** Before, a page on another site open
  in the same browser could post to `/__pixelagent/apply` and change source
  files while the dev server was running. A dev server reached from another
  machine or from outside a container is now refused, and Apply falls back to
  the clipboard; a host other than `localhost` has to be listed in Vite's
  `server.allowedHosts`.
- Apply to a global stylesheet no longer fails with "No stylesheet rule" when
  the element has several classes and only an earlier one has a rule, such as
  `class="logo react"` styled by `.logo`.
- Dragging a label back to where it started restores the starting value, and
  a drag records an undo step only when the value moves.
- The Edit flyout is placed by its full height, so it no longer lands low and
  scrolls after a section change.

## [0.1.32] - 2026-12-27

### Added

**On the page, in Edit mode**

- **Drag padding, margin and gap.** They show as bands on the selected element.
  A drag snaps to the page's spacing tokens; Alt mirrors the opposite side,
  Cmd/Ctrl moves by 1px, Shift by 8px. Arrow keys step a focused band, and
  Enter or a double-click takes a typed value. Pointing at a band names it and
  shows its value (`padding-top 24 · --space-xl · drag`).
- **Resize handles.** A drag writes the property the layout already uses:
  `flex-basis`, `max-width`, `min-height`, or `width` / `height`. Shared widths
  snap to twelve columns of the container, drawn while dragging; other sizes
  snap to 4px. Shift keeps the aspect ratio, Alt moves by 1px.
- **Resize a grid item** by its corner, in whole tracks (`span N`). Only that
  item changes, whatever the scope.
- **Set a picture's focal point** by dragging it inside its frame, for
  `object-fit: cover` and `background-size: cover`.
- **Move a page section** among its siblings with a grip, buttons or
  Alt+Up / Alt+Down, in handoff mode.
- **Hold `\` to see the original.** Pending style, text, variable and order
  changes come off the page while the key is held and return on release. The
  Changes list has a button that does the same.
- **Hold Alt (Option on macOS) to click the page** while annotating or editing,
  to open a menu or tab and pick what is inside it.

**In the Edit panel**

- **Motion section.** Duration, delay and easing for each CSS transition and
  animation, a curve editor, one speed for the whole element, and Replay.
- **Variables section.** The custom properties the element reads, editable
  where they are defined.
- **Match design.** Paste a layer's CSS from a design tool, see what differs and
  apply the rows you keep, using the page's tokens where values match. An image
  can be laid over the element to compare. Nothing pasted leaves the page.
- **Targeting** can hold a hover, focus or active state, switch variants on the
  root element (a theme, for example), and limit an edit to one `@media` width.

**Check mode**

- **Stress** lengthens the page's text by 40% or to double and lists what
  overflows because of it.
- **Lint** lists colours and lengths close to one of the page's tokens, and
  elements that differ from their siblings. A token finding can be fixed in
  place and goes out with the next Apply.

**Apply, handoff and setup**

- **Apply checks its result.** The page's computed styles are compared with what
  was asked, and the status says when something did not match. Pasting a handoff
  in Edit mode with nothing selected runs the same check.
- `apply_handoff` applies reorders to the source by moving the JSX blocks. It
  refuses, and leaves the file as it was, for `.map()` lists, items from another
  file and lines shared with other code.
- New MCP tool `handoff_pr_body`: a pull request description built from a
  handoff and the results of applying it.
- `npx pixelagent setup` ends with the install steps left for the project's
  framework, so an agent can finish the install from one prompt.
- `npx pixelagent setup` registers the server for Codex in `.codex/config.toml`
  and adds a pointer to the skill prompt in `AGENTS.md`. Both are appended once;
  existing content is kept.
- `npx pixelagent setup` registers the server for Gemini CLI in
  `.gemini/settings.json` and adds the skill prompt pointer to `GEMINI.md`.
  Other settings in that file are kept.

### Changed

- **The toolbar keeps its mode tabs.** Annotate, Edit and Check stay visible
  while a mode is on, the current one is marked, and clicking another switches
  straight to it. Before, the tabs gave way to a mode badge and changing mode
  meant Close first.
- The toolbar is a row of separate glass pieces: the drag handle, the tabs, the
  actions for the current mode, and Settings or Close. It stays centred as the
  actions come and go.
- Edit's Apply and Reset are also on the toolbar once something is pending.
  Clicking another tab with unapplied changes keeps Edit open and says "Apply
  or Reset to open …" above the toolbar; doing either goes on to that tab.
  Handoff mode switches freely, since Copy handoff leaves changes pending.
- While idle, the Annotate tab shows how many annotations the session holds.
- **Settings menu.** It opens from the Settings button, above the toolbar, and
  below it when the toolbar sits near the top of the window. Glass is a new
  Auto / Frosted / Dim control for pages where the automatic choice reads
  badly; it lasts until the page reloads. When Apply has nowhere to write and
  only copies to the clipboard, the menu says so.
- The Edit rail is split into target, properties and actions. A section with
  nothing to show for the element is dimmed and says "(empty)"; Content is now
  dimmed instead of hidden, so every digit from 1 to 8 opens a section.
- Pin, root variants and Write to sit under Advanced in Targeting.
- The selection is a 1px line 2px clear of the element, so the element's own
  border, ring or shadow stays visible.
- Edits follow the `@media` or `@container` rule that sets the value. One Apply
  can therefore send more than one payload for an element; payloads have new
  optional `media` and `container` fields.
- Tailwind: spans, sizes, timing, focal points and row / column gaps are written
  as utilities, replacing the existing one.
- Scroll areas in the overlay use one thin scrollbar.
- The brand mark on the toolbar moves on hover.

### Removed

- The host theme toggle in the settings menu. It set the theme attribute on
  `<html>`; on a page with one theme nothing changed except that the toolbar
  took the page for a light one. `onHostThemeChange` is still accepted and is
  never called.

### Fixed

- Undo also takes back the pending change. It restored the page but left the
  change in the count, so Apply sent a value that had been undone.
- Apply and Reset revert every edited element, not only the selected one.
- Long values in the Changes list are shown in full on up to two lines. A text
  change read "See you… / See your…".
- The source plugin no longer stamps three.js objects. In React Three Fiber the
  attribute could stop a mesh from rendering.
- Tailwind: editing a colour no longer removes utilities such as `bg-cover`,
  `text-center` or `border-dashed`.
- The settings menu no longer opens over the toolbar and past the bottom of the
  window.
- `npx pixelagent setup` writes the Claude Code server entry to `.mcp.json` in
  the project root. It wrote `.claude/mcp.json`, which Claude Code does not
  read, so the server never showed up. An old `.claude/mcp.json` is left alone
  and can be deleted.

### Known limits

- The toolbar's separate glass pieces and the on-page handles have not been
  checked in Safari itself, or on a touch device.
- The spacing hint needs a pointer that hovers, so touch devices do not show it.

## [0.1.31] - 2026-12-26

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
