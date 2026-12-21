# 7. Fabric layout and saving

## Lay the copies out on a fabric roll

1. Click the **Fabric rolls** tab (or press `Ctrl/Cmd+Shift+3`).
2. Select the roll and check its settings in the left panel:
   - **Roll width**: `150` cm,
   - **Spacing**: `1` cm,
   - **allow 90° rotation**: on,
   - **grainline lock**: on (the piece has a vertical grainline, so it will not
     be rotated automatically).
3. Click **Auto layout**. The layout expands the piece's **Quantity** (2) into
   two placements and packs them side by side, using the structured quantity
   rather than a manual copy.

![Auto layout of two copies on a 150 cm roll](assets/guide-fabric.jpg){ .doc-shot }
<p class="doc-caption">Two automatically packed copies on the Silnylon roll. Roll stats show used length and 42.5 % utilization; placements can still be edited.</p>

## Inspect and adjust placements

- The right panel shows roll consumption: roll width, used length, fabric area,
  material area, utilization and placement count, plus totals across all rolls.
- Select a placement card to edit **X across width**, **Y along length**,
  **Rotation** and **Mirror**, or drag the piece on the roll.
- Rotate with the handle or `0° / 90° / 180° / 270°` presets. `R` and
  `Shift+R` rotate by 90° from the keyboard; `A` runs auto layout.
- Dragging and arrow nudges show a ghost and commit one undo step; `Esc`
  cancels. X is clamped to the roll width and Y starts at 0; overlapping pieces
  produce a non-blocking warning. A piece wider than the roll reports an error
  and keeps the last valid preview visible.
- **Download SVG** in “Export roll preview” saves the packed roll with labels
  and utilization information.

## Save the project

Click **Save** in the top bar to download `My_stuff_sack.myogproj` (or use the
system file picker when available). The file contains variables, piece
definitions, sheet instances, rolls, placements and settings. Use **Open**
(`Ctrl/Cmd+O`) to load it again; validation reports clear paths if something is
wrong.

The browser autosave keeps your work between reloads on the same browser and
address. To continue from the finished example, open the live example below and
use **Save** to create your own copy.

[Open finished example live]({{APP_URL}}?example=stuff-sack){ .md-button .md-button--primary }
[Download stuff-sack.myogproj]({{APP_URL}}examples/stuff-sack.myogproj){ .md-button }

## Where next?

- [Live examples](live-examples.md) – more finished projects to explore.
- [Connections](connections.md) – curves, multi-point connections and hem folds.
- [Settings & details](settings-and-details.md) – holes, darts, operations and annotations.
- [Sheet](sheet.md) and [Fabric rolls](fabric.md) – complete references.
