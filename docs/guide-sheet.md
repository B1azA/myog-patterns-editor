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
   lines while dragging. Negative X/Y are allowed; the sheet grows around the
   logical origin.

If bounding boxes overlap, a non-blocking warning appears; the preview still
renders.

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
  “Print at 100%” instructions; the browser dialog creates the PDF.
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
