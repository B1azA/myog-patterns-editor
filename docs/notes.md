# Notes & lists

The **Notes** tab manages named bullet lists and checklists such as packing
lists, material lists or to-do lists. Notes are independent of pattern pieces:
they do not affect material calculations, fabric rolls or seam matching.

![Notes tab](assets/guide-sheet.jpg){ .doc-shot }
<p class="doc-caption">Notes tab: named lists on the left, physical-size preview in the middle, list items and styles on the right.</p>

## Creating lists

- **+ New** creates a named list; **Duplicate** copies the active list and its
  items; **Delete** removes the list and every placement of it from all sheets.
- **Title** is the heading printed above the list; hide it with **show title**
  when you only want the bullet/checkbox lines.
- **List style** switches between `bullets` (`•`) and `checklist` (square
  checkboxes). Checklist items can be marked as checked in the editor; checked
  items get a tick mark on the sheet and a strike-through only in the preview.
- **Font**, **Width** and **Line height** control the physical text size, text
  wrapping width and line spacing in the project base unit. **Color** sets the
  text/box colour.
- **Items** are edited as a list: add with **+ Item**, edit the text, reorder
  with `↑`/`↓` and remove with `✕`.

Long lines wrap automatically to the configured width; the preview shows the
note at real physical size.

## Placing notes on a sheet

In the **Sheet** tab, use **Add note…** in the left panel to place a copy of a
note list on the active sheet. Placed notes behave like other sheet objects:

- click a placed note on the canvas to select it, drag it to move it, or use
  arrow keys (hold `Ctrl/Cmd` for 1/10 of the grid step),
- edit exact **X/Y** and **Rotation** in the left card, or double-click the note
  on the canvas to open its quick editor,
- the note can be removed with `✕` or from the double-click dialog,
- on an **automatic** sheet, notes are included in the grown sheet bounds;
  on a **fixed** sheet they are positioned from the top-left corner and any
  overflow is clipped with a warning.

### Style overrides on the sheet

Each placed note inherits the style from the Notes tab, but its style can be
overridden directly on the sheet:

- list style (`bullets` / `checklist`),
- font size, wrap width, line height, colour and show-title.

Overrides are stored with the sheet placement only. **Reset to note style**
clears all overrides so the placement follows later edits to the note list
again.

Placed notes are included in the **SVG sheet** export and in **Print tiled
pages / PDF**; they are not part of DXF or overview material calculations.
