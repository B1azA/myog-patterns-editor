# Fabric rolls

The **Fabric rolls** tab lays pieces out on one or more rolls of fabric and
tracks consumption and utilization.

![Fabric roll after auto layout](assets/guide-fabric.jpg){ .doc-shot }
<p class="doc-caption">The Silnylon roll after Auto layout: two placements packed side by side, consumption and roll totals on the right, and placement cards with exact X/Y/rotation fields.</p>

## Rolls

- **+ Roll** adds a new roll (`Shift+N`). Each roll card shows the roll name,
  width, placement count and used length; `✕` removes a roll.
- Select a roll card to edit its settings on the left:
  - **Name** – display name and SVG export title;
  - **Roll width** – usable width in project units; pieces wider than the roll
    report an error;
  - **Spacing** – clearance between pieces and rows in automatic layout;
  - **allow 90° rotation** – allow auto layout to rotate pieces by 90° to pack
    better;
  - **grainline lock** – never rotate pieces that have a grainline set during
    auto layout; manual rotation still works (with a warning);
  - **Pieces to use in auto layout** – choose which piece definitions are
    included (default all); **Use all pieces** resets the selection. Automatic
    layout respects structured **Quantity** and expands each piece into that
    many copies.
- **Add piece manually…** adds one copy of a definition at a free position.
- **Auto layout** (`A`) packs the selected pieces using shelf packing, spacing,
  rotation and grainline settings. It replaces current placements; **Undo**
  restores them.

## Placements

Double-click a placed piece on the canvas to open its quick actions (X/Y,
rotation, mirror, remove, open piece definition). Use `Ctrl/Cmd` + left-drag
(or middle mouse drag) to pan the roll canvas.

Select a placement card on the right to edit it:

| Field | Meaning |
| --- | --- |
| **X across width** | Left edge across the roll width (project units). |
| **Y along length** | Top edge along the roll length. |
| **Rotation (deg clockwise)** | Rotation angle around the piece bounds centre. |
| **Mirror → horizontal** | Mirror horizontally before rotation. |
| Preset buttons | `0° / 90° / 180° / 270°`; `Remove` deletes the placement. |

You can also drag pieces on the roll. X is clamped to the roll width and Y
starts at 0; pieces snap to other pieces while dragging with guide lines. A
ghost preview shows the new position and `Esc` cancels an uncommitted gesture.
Overlapping bounding boxes produce a non-blocking warning. Rolls that are too
narrow report an error and keep the last valid preview visible.

## Statistics and export

- **Consumption — <roll>**: roll width, used length, fabric area, material
  area, utilization and placement count.
- **All rolls totals**: number of rolls, sum of used lengths, fabric area,
  material area and utilization across all rolls.
- **Export roll preview → Download SVG** saves the roll preview with labels,
  dimensions and utilization information in the current unit.

## Shortcuts

| Key | Action |
| --- | --- |
| `A` | Auto layout pieces on the active roll |
| `Shift+N` | Add a new roll |
| `R` / `Shift+R` | Rotate selected placement clockwise / counter-clockwise by 90° |
| Arrows | Move selected placement by one grid step (`Ctrl/Cmd` = 1/10) |
