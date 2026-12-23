# Sheet

The **Sheet** tab turns piece definitions into physical placements, checks
overlaps and produces print-ready output and exports.

![Sheet tab with two instances](assets/guide-sheet.jpg){ .doc-shot }
<p class="doc-caption">Sheet tab: instance list and exact coordinates on the left, sheet preview in the middle, stats, appearance, printing and export on the right.</p>

## Sheets

A project can contain several independent **sheets** – useful when a larger
project puts panels, pockets and straps on separate pages. The left panel lists
all sheets with their size mode and instance count.

- **+ Sheet** creates another sheet (inheriting the active sheet’s size,
  appearance and print settings) and makes it active.
- **Duplicate** copies the active sheet including its placed instances.
- **Remove** deletes the active sheet; the last remaining sheet cannot be removed.
- Click a sheet in the list to switch to it. Each sheet keeps its own title,
  size, settings, print options and instances.
- Rename the active sheet in **Sheet appearance → Title** or in the size/settings
  panels; the title is also printed in the footer.

## Sheet size

Open **Sheet size** in the right panel:

- **Automatic (fit content)** grows the sheet around the placed instances.
  Negative X/Y coordinates grow the sheet left/up.
- **Fixed size** keeps the sheet at a chosen paper format or custom dimensions.
  Choose a preset (`A0`–`A6`, `Letter`, `Legal`, `Tabloid`, `Ledger`,
  `Executive`), orientation, or edit **Width / Height** directly in the project
  base unit (editing a dimension switches the preset to `Custom`).
- On a fixed sheet the origin `(0, 0)` is the top-left corner of the paper;
  `X`/`Y` place the piece from that corner. If a piece extends past the sheet
  edge, only the visible part is drawn in the preview and exports, and a
  non-blocking warning reports the clipped piece.

## Instances

- **+ First piece** adds an instance of the first piece definition.
- **Duplicate** (`Shift+D`) copies the selected instance.
- Use the **Add piece definition…** dropdown to add another definition.
- Click the `✕` button on an instance card to remove it.
- Select an instance card to edit it:
  - **X / Y** – position in project units relative to the logical sheet origin
    (on automatic sheets negative values grow the sheet left/up; on fixed sheets
    they are measured from the top-left paper corner and overflow is clipped);
  - **Rotation** – degrees clockwise;
  - **Mirror → horizontal** – mirrors the piece about its bounding-box centre;
  - preset buttons **0° / 90° / 180° / 270°**.
- Hold `Ctrl/Cmd` while left-dragging (or use the middle mouse button) to pan
  the canvas; plain left-drag on empty canvas does not pan.
- Double-click a placed piece on the canvas to open its quick menu (X/Y,
  rotation, mirror, duplicate, remove, open piece definition).
- Drag a piece on the sheet to move it. With an instance selected, drag the
  round handle above the piece to rotate (15° snap; hold `Shift` for free
  rotation).
- While dragging/nudging, a red/blue ghost shows the target position; release
  commits one undo step, `Esc` cancels an uncommitted gesture.
- Snapping works to the grid and to bounding-box edges/centres of other pieces,
  displaying guide lines.
- Overlapping bounding boxes produce a non-blocking warning; `Esc` cancels a
  drag, arrow keys move the selected piece by the grid step (`Ctrl/Cmd` = 1/10).

## Placed notes

Use **Add note…** in the left panel to place a list created in the **Notes**
tab. Placed notes can be selected, dragged on the canvas, positioned with X/Y,
rotated, duplicated/removed and opened with a double-click. Their style
(bullets/checklist, font size, wrap width, line height, colour, show title) can
be overridden directly on the sheet; **Reset to note style** returns to the
note default. Notes are exported in SVG and tiled PDF/print output and are
excluded from material area calculations. See [Notes & lists](notes.md).

## Statistics

The **Occupied area & sheet stats** card reports the sheet size, number of
instances, material area, sheet area and utilization for the current layout.

## Sheet appearance

| Field | Effect |
| --- | --- |
| **Title** | Title shown in the sheet list and printed in the sheet footer. |
| **Margin / Gap** | Empty border (automatic sheets) and spacing before the footer/calibration block; fixed sheets anchor the footer at the bottom margin. |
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
numbers, a 1:1 check bar and “Print at 100%” instructions. Pages with a
neighbour on the right or bottom edge also show a red dashed trim guide
connecting the registration crosses with a small scissors symbol; cut along
that guide on one page and align the next page's crosses to the cut edge. The
browser print dialog produces the PDF; no server is involved.

![Tiled print preview with trim guides and scissors](assets/tiled-trim-guides.jpg){ .doc-shot }
<p class="doc-caption">Tiled print preview: pages with a neighbour on the right or bottom show dashed trim guides with a scissors symbol.</p>

## Export

| Button | Output |
| --- | --- |
| **SVG sheet** | Complete sheet at 1:1 physical scale, including placed notes and checklists. |
| **DXF** | ASCII DXF R12 with layers `CUT`, `STITCH`, `NOTCH`, `FOLD`, `FOLD_LINE`, `DART`, `LABEL` in the display/export unit. Notes are not included in DXF. |
| **Overview CSV** | Table of placed pieces, quantities, dimensions, areas and edge lengths. |
| **Overview JSON** | Structured overview of placements, measurements and totals. |

Placed notes and checklists are exported in **SVG** and **Print tiled pages /
PDF**, clipped to fixed sheets like pattern pieces. They are excluded from DXF
and from material/overview calculations.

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
