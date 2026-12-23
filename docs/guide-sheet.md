# 6. Sheet and printing

The **Sheet** tab turns piece definitions into physical placements and export
files.

![Two stuff sack copies on the sheet](assets/guide-sheet.jpg){ .doc-shot }
<p class="doc-caption">The Sheet tab: two copies of the piece, appearance settings, occupied-area statistics, tiled printing and export buttons.</p>

## Place two copies

1. Click the **Sheet** tab (or press `Ctrl/Cmd+Shift+2`).
2. Click **+ First piece** twice. Two instances of the only piece definition
   appear in the left panel and on the sheet; the example project also has two
   instances positioned at X = 0 and X = 34 cm.
3. Select an instance card to edit **X**, **Y** and **Rotation** numerically, or
   tick **Mirror → horizontal**.
4. On the canvas, drag a piece to move it. Use the round handle above the
   selected piece to rotate (15° snap, hold `Shift` for free rotation), or use
   the `0° / 90° / 180° / 270°` preset buttons.
5. Pieces snap to the grid and to edges/centres of other pieces, showing guide
   lines while dragging. On an automatic sheet negative X/Y are allowed and the
   sheet grows around the logical origin.

If bounding boxes overlap, a non-blocking warning appears; the preview still
renders.

### More sheets and fixed formats

- Use **+ Sheet** in the left panel to create another sheet, **Duplicate** to
  copy the active one or **Remove** to delete it. Each sheet has its own title,
  size, settings, print options, piece instances and placed notes; switch
  sheets by clicking their entry in the list.
- In **Sheet size** choose **Fixed size** to lock the sheet to `A4`, `A0`,
  `Letter`, another paper preset or a custom width/height in the project base
  unit. Presets support portrait and landscape orientation.
- On a fixed sheet, coordinates are measured from the top-left corner of the
  paper. If a piece or note does not fit, the part outside the sheet is clipped
  in the preview and exports, and the right panel shows a non-blocking overflow
  warning.

![Multiple sheets and a fixed landscape format](assets/sheet-multiple.jpg){ .doc-shot }
<p class="doc-caption">The left panel lists all sheets; Sheet size lets you switch between automatic growth and fixed paper formats such as A4 landscape.</p>

### Notes and checklists on the sheet

Use **Add note…** in the left panel to place a named list or checklist from the
**Notes** tab. Drag it on the canvas to position it, edit X/Y/rotation
numerically, or double-click it for its quick editor. The list style, font
size, width, line height, colour and title visibility can be changed directly
for that sheet placement; **Reset to note style** clears those overrides.

![A checklist placed on a sheet](assets/sheet-notes.jpg){ .doc-shot }
<p class="doc-caption">A placed note or checklist sits directly on the sheet and can be dragged, rotated and restyled for that sheet.</p>

## Appearance and statistics

- The right panel shows **sheet size**, instance count, material/sheet area and
  utilization.
- **Sheet appearance** controls the title, margin, gap, edge labels, length
  table, notches, darts, hem fold lines, point markers, calibration square,
  line colours and notch overhang.
- The example enables edge labels, length table and hem fold lines so the
  printed pattern is self-explanatory.

## Print and export

- **Print & tiled pages** – choose paper (A0–A6, Letter, Legal, …),
  orientation, overlap and printable margin, then click **Print tiled pages /
  PDF**. Pages include registration marks, a 1:1 check bar and
  “Print at 100%” instructions; the browser dialog creates the PDF. Pages with
  a right or bottom neighbour also carry a dashed trim guide connecting the
  registration crosses with a scissors symbol, so you know which margin to cut.
- **Export** – **SVG sheet**, **DXF**, **Overview CSV** and **Overview JSON**.
  DXF uses separate layers (`CUT`, `STITCH`, `NOTCH`, `FOLD`, `FOLD_LINE`,
  `DART`, `LABEL`).
- Changing **Display / export** in the top bar changes units in labels and
  exports; physical scale is always 1:1.

## Keyboard shortcuts on Sheet

| Key | Action |
| --- | --- |
| `A` | Add an instance of the first piece |
| `Shift+D` | Duplicate the selected instance |
| `R` / `Shift+R` | Rotate clockwise / counter-clockwise by 90° |
| Arrows | Move the selected piece by one grid step (`Ctrl/Cmd` = 1/10) |

## What you learned

- [Sheet](sheet.md) – complete Sheet reference.
- [Projects, shortcuts & hints](projects-and-shortcuts.md) – all shortcuts.

Next: [7. Fabric layout and saving](guide-fabric.md).
