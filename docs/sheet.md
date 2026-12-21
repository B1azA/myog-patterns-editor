# Sheet

The **Sheet** tab turns piece definitions into physical placements, checks
overlaps and produces print-ready output and exports.

![Sheet tab with two instances](assets/guide-sheet.jpg){ .doc-shot }
<p class="doc-caption">Sheet tab: instance list and exact coordinates on the left, sheet preview in the middle, stats, appearance, printing and export on the right.</p>

## Instances

- **+ First piece** adds an instance of the first piece definition.
- **Duplicate** (`Shift+D`) copies the selected instance.
- Use the **Add piece definition…** dropdown to add another definition.
- Click the `✕` button on an instance card to remove it.
- Select an instance card to edit it:
  - **X / Y** – position in project units relative to the logical sheet origin
    (negative values are allowed and grow the sheet left/up);
  - **Rotation** – degrees clockwise;
  - **Mirror → horizontal** – mirrors the piece about its bounding-box centre;
  - preset buttons **0° / 90° / 180° / 270°**.
- Drag a piece on the sheet to move it. With an instance selected, drag the
  round handle above the piece to rotate (15° snap; hold `Shift` for free
  rotation).
- While dragging/nudging, a red/blue ghost shows the target position; release
  commits one undo step, `Esc` cancels an uncommitted gesture.
- Snapping works to the grid and to bounding-box edges/centres of other pieces,
  displaying guide lines.
- Overlapping bounding boxes produce a non-blocking warning; `Esc` cancels a
  drag, arrow keys move the selected piece by the grid step (`Ctrl/Cmd` = 1/10).

## Statistics

The **Occupied area & sheet stats** card reports the sheet size, number of
instances, material area, sheet area and utilization for the current layout.

## Sheet appearance

| Field | Effect |
| --- | --- |
| **Title** | Title printed in the sheet footer and used for identification. |
| **Margin / Gap** | Empty border around the content and spacing before the footer/calibration block. |
| **edge labels** | Draws editable edge letters (`A`, `B`, …) along the stitch line and includes them in the length table. |
| **length table** | Prints stitch lengths, allowances and connection types below each piece. |
| **notches** | Shows notch marks on the sheet preview/exports. |
| **darts** | Shows dart lines and labels. |
| **hem folds** | Shows internal dotted fold lines for folded hems. |
| **point markers** | Draws built piece points and their labels. |
| **calibration square** | Prints a 50 mm calibration square and scale check in the footer (unit-labelled). |
| **Stitch color / Cut color / Fold color / Notch color / Edge label color / Dart color** | Colours used in the SVG preview and exports. Fold colour applies to cut-on-fold edges and hem fold lines. |
| **Notch overhang** | How far notch marks extend beyond the stitch/cut line. |

## Print & tiled pages

| Field | Effect |
| --- | --- |
| **Paper** | Paper format for tiled pages (A0–A6, Letter, Legal, Tabloid, Ledger, Executive). |
| **Orientation** | Portrait or landscape. |
| **Overlap** | Overlap between neighbouring pages for alignment and taping. |
| **Printable margin** | Unprintable margin kept clear around page registration marks. |

Click **Print tiled pages / PDF** to render pages with registration marks, page
numbers, a 1:1 check bar and “Print at 100%” instructions. The browser print
dialog produces the PDF; no server is involved.

## Export

| Button | Output |
| --- | --- |
| **SVG sheet** | Complete sheet at 1:1 physical scale. |
| **DXF** | ASCII DXF R12 with layers `CUT`, `STITCH`, `NOTCH`, `FOLD`, `FOLD_LINE`, `DART`, `LABEL` in the display/export unit. |
| **Overview CSV** | Table of placed pieces, quantities, dimensions, areas and edge lengths. |
| **Overview JSON** | Structured overview of placements, measurements and totals. |

The current **Display / export** unit is noted below the buttons. Switching it
only converts final values/labels; physical scale stays 1:1.

## Sheet shortcuts

| Key | Action |
| --- | --- |
| `A` | Add an instance of the first piece |
| `Shift+D` | Duplicate selected instance |
| `R` / `Shift+R` | Rotate selected instance clockwise / counter-clockwise by 90° |
| Arrows | Move selected instance by one grid step (`Ctrl/Cmd` = 1/10) |
| `+`/`-`, `F`, `G`, `S` | Zoom, fit, grid, snap |
