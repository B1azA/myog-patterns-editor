# Piece editor

The **Piece editor** tab is where piece definitions are drafted and edited.
Every piece is defined by a start point, a chain of points/connections, its
settings, metadata and optional holes, operations and annotations.

## Layout

- **Left panel** – list of piece definitions (`+ New`, `Duplicate`, `Delete`),
  global variables and an expression help box.
- **Canvas toolbar** – `+ Add point`, connection type dropdown, `Add
  connection`, zoom `−`/`+`, `Fit`, `grid`, `snap` and the grid step field.
- **Canvas** – grid, interactive point handles, edge hit areas, preview or
  invalid-state schematic.
- **Inspector (right panel)** – rows for Settings & metadata, Local variables,
  Points, Start point, Connections, Holes, Post-build operations, Free
  annotations, Internal seams and Seam matching.

![The Piece editor overview](assets/overview.jpg){ .doc-shot }
<p class="doc-caption">Piece editor with a finished piece: start point green, last target amber, stitch red dashed, cut black solid, hem fold dotted blue and metadata inside the preview.</p>

## Canvas controls

| Action | How |
| --- | --- |
| Pan | `Ctrl/Cmd` + left-drag empty canvas (or over objects), or middle mouse drag |
| Zoom | Mouse wheel around cursor, toolbar `−`/`+`, `+`/`-` keys |
| Fit view | Toolbar **Fit** or `F` |
| Grid | Checkbox **grid** or `G` |
| Snap to grid | Checkbox **snap** or `S` |
| Grid step | Number field next to snap (also arrow-key nudge step) |
| Select point | Click its handle |
| Move point | Drag handle; arrow keys move by grid step, `Ctrl/Cmd` + arrows by 1/10; or edit X/Y expressions |
| Select edge | Click its line in the canvas |
| Select annotation | Click the text box; drag to move, use the round handle to rotate and corner handle to resize |
| Select internal seam / hole | Click its line or one of its node handles; drag a node or the whole curve |
| Delete | `Delete`/`Backspace` removes the selected unused point, connection, annotation, internal seam or hole |
| Edit object in dialog | Double-click a point, connection, annotation, internal seam or hole; `Esc` or backdrop closes |
| Undo / Redo | `Ctrl/Cmd+Z` / `Ctrl/Cmd+Shift+Z` or `Ctrl/Cmd+Y` |

While dragging a point, annotation, internal seam node/curve or hole node/hole,
a ghost shows the new position immediately and commits one undo step on release
(or after a short pause for arrow nudges). `Esc` cancels an uncommitted gesture.
Plain left-drag on empty canvas no longer pans the view – hold `Ctrl/Cmd` (or
use the middle mouse button) so dragging an object never moves the canvas by
accident. Arrow keys move the selected annotation, seam or hole by the grid
step (`Ctrl/Cmd` = 1/10).

### Adding points and connections

- **+ Add point** (`P`) is a sticky toggle: click empty canvas to add points at
  snapped coordinates; `Esc` or clicking the button again stops the mode.
- **Add connection** (`C`) is also sticky. Click target points on the canvas or
  use **Use as target** in the Points cards. `Close` connections return to the
  start point; multi-point types (`polyline`, `spline`, `arc3`) extend one edge
  and `Enter` finishes the current curve.
- The **Connection type** dropdown (`T`/`Shift+T` cycles, `1`–`9` and `0` =
  Close choose directly) shows a hint for each option after a short hover.

## Points and expressions

Each point has a unique name, an X expression and a Y expression. Coordinates
use the fixed project base unit and **y grows downward**.

Expressions support arithmetic (`+ - * / ** ( )`), functions `min`, `max`,
`abs`, `sqrt`, `sin`, `cos`, `tan` (degrees) and `pi`, global and local
variables, and references to other points: `[name].x` and `[name].y`.
The same point references and piece length calls work in every numeric
expression in the Piece inspector (start corners, connections, folds, notches,
internal seams, holes, operations, annotations and piece settings). Variable
expressions stay arithmetic-only so their values remain independent of a piece.

- Point names must be unique within the piece; they are used in connection
  targets and `[name]` references.
- Removing a point that is used as the start point or a connection target is
  disabled; change the references first.
- Invalid expressions or circular point references mark the piece invalid and
  report a path such as `points[2].x` or `Unknown point 'missing'`.
- The **Start point** section selects the piece start point and can round the
  start corner with **Corner radius** and **Corner allowance**.

### Cross-piece references and path length

- **Point in another piece:** `'Piece_technical_name'[point].x` or `.y`, for
  example `'patch_pocket'[2].x`. The technical name is the piece **Name
  (technical)** field.
- **Stitch length along an edge:** `(point1, point2, edge)` measures the
  current piece between two named points along the selected edge path.
  `'Piece_technical_name'(point1, point2, edge)` measures another piece.
  The edge is an edge letter such as `A`, `B` or `AA`. For a closed piece the
  edge selects which of the two paths between the points is measured; for an
  open piece there is only one path.

```text
'patch_pocket'[2].x + 2
(1, 2, A) / 2
'patch_pocket'(1, 2, A) / 10
```

Points and piece names are matched by their editor names. Point and length
references are resolved before the expression is evaluated, so they can be
combined with variables and arithmetic. A point in a rounded corner resolves
to the nearest point on the stitch curve. Cross-piece length references detect
cycles (`Panel -> Strap -> Panel`); a piece cannot use its own length in its
outline geometry, but self-length is available for non-outline fields such as
internal seams, notches, annotations and operations.

The Points panel is shown below with expressions referencing `W` and `H`:

![Points panel](assets/guide-points.jpg){ .doc-shot }
<p class="doc-caption">Point names, X/Y expressions, and the start point where the connection chain begins.</p>

## Preview rendering

The preview is rendered by the Python library using the real geometry:

- **stitch line** – dashed red;
- **cut line** – solid black, offset by per-edge allowances and joined with the
  piece join style;
- **hem fold lines** – dotted blue internal lines with a `fold` label;
- **fold edges** – blue dash-dot lines with `cut on fold` label;
- **holes** – cut and stitch outlines;
- **notches, darts, grainline, edge labels, length table, metadata and
  annotations**;
- **point handles** – start green, last connection target amber, active/selected
  red.

Line widths and text sizes are kept at a constant screen size across zoom and
piece scale, so small features stay readable. The dark theme recolours the
preview for contrast.

![Dark theme preview](assets/piece-dark.jpg){ .doc-shot }
<p class="doc-caption">The Piece preview adapts to dark theme; points, labels and fold lines stay readable.</p>

## Invalid state and warnings

When evaluation fails:

- the inspector badge shows **invalid**;
- the canvas shows **“This piece can’t be drawn yet”** with a friendly list of
  problems. Each problem names the object and field in plain language (for
  example **Point 2 · X coordinate** or **Connection #1 · Allowance**), explains
  what is wrong, and suggests how to fix it (including “Did you mean …?” for
  misspelled variables and points);
- **Go to field** scrolls to the affected control, expands its section, flashes
  it and focuses the input;
- the original technical path and message stay available under **Technical
  details** for debugging and copying;
- the canvas draws a live **schematic** from the current points and connections
  instead of a stale preview. Deleting geometry updates the schematic
  immediately.

Soft issues, such as a self-intersecting cut line, overlapping holes or dropped
notches on an edge consumed by corner rounding, appear under **Warnings — check
these (not blocking)** while the piece stays valid. See
[Errors, warnings & help](errors-and-help.md) for the full guide.

## Measuring distances

The **Measure** tool (`M`) is a temporary overlay for checking lengths directly
on the piece. It is available only in the Piece editor and is never saved in the
project or exported.

1. Click **Measure** in the canvas toolbar or press `M`.
2. Click points on the canvas. The cursor snaps magnetically to:
   - defined piece points (shown as `Point 1`, `Point 2`, …) with priority,
   - any visible curve – the **cut line**, **stitch line**, **hole** contours
     (stitch and cut) and **internal seams**.
   When nothing is in snapping range, a free point is placed at the click.
3. Keep clicking to build a polyline; the HUD shows each segment length and the
   **Total** sum. `Backspace`/`Delete` removes the last point; **Undo last** and
   **Clear** are also in the HUD.
4. `Esc` or **Measure** again leaves the tool and clears the overlay. Middle
   mouse dragging pans and the wheel still zooms while measuring.

![Measure tool with straight segments](assets/measure-tool.jpg){ .doc-shot }
<p class="doc-caption">Measure mode snapping to three points of the stuff sack: two straight segments of 30 cm and 40 cm and the 70 cm total. The HUD lets you switch between Straight and Along curve modes.</p>

### Straight vs. Along curve

- **Straight** (default) – total is the sum of straight-line distances between
  consecutive clicked points (chords).
- **Along curve** – each segment is measured as arc length **along one
  continuous curve**: the whole cut loop, the whole stitch loop, a hole contour
  (stitch or cut), or one internal seam. For closed loops the shorter arc
  between the two points is used; add intermediate points to follow a longer
  route.
  - Both endpoints must lie on the same continuous curve. If they do not (for
    example one point on the stitch outline and one on an internal seam), the
    point is rejected with a notice and no invalid segment is added.
  - Defined points at rounded corners that are not on the curve itself are
    rejected in this mode; snap directly to the curve instead.
  - The segment row shows the curve name, e.g. `· Stitch line`.

Measurements use the current **Display / export** unit and update if it is
switched. Snapping tolerance is constant on screen (about 10–13 px), so it works
the same at any zoom. Measurement geometry comes from the built piece result, so
it follows corners, curves, fillets, holes and internal seams accurately.

## Hints

Hover labels, inputs, buttons or dropdown options for a moment, or focus them
with `Tab`, to see a hint explaining what the parameter does and what it
affects. See [Projects, shortcuts & hints](projects-and-shortcuts.md).
