# Internal seams

**Internal seams** are sewing or attachment guide curves drawn **inside a
piece**. Use them to mark where another piece, a strap, a zipper or a pocket
should be sewn onto the fabric – for example a strap ending halfway across a
panel – or any curved line you need to transfer to the fabric. They are
markings only: unlike outline connections they have no seam allowance, cut line
or corner offset.

![Internal seams section in the inspector and rendered seam line](assets/internal-seams.jpg){ .doc-shot }
<p class="doc-caption">The Feature playground's curved panel with a “Strap line” internal seam (dashed teal with a label). The inspector section edits its type, nodes, label and notches.</p>

## Drawing an internal seam

1. Click **Draw seam** in the canvas toolbar (or in the **Internal seams**
   section of the inspector).
2. Click inside the piece to place nodes in order. Each click adds a node; the
   dashed draft preview follows your clicks. Grid snapping follows the **snap**
   checkbox.
3. Finish with **Enter**, a **double-click**, or click **Finish seam** in the
   toolbar. To discard the unfinished draft, press `Esc` or click **Cancel
   seam**.

A new seam is created as a **Spline** (straight for two nodes, curved through
three or more). Select the card in the **Internal seams** section to edit it.

!!! tip "Strap lines and matching lengths"
    For a strap attached along a line in the middle of a panel, draw the line
    between the two attachment endpoints, give it a clear label such as
    `Strap line`, and use it in [Seam matching](#seam-matching). Draw both
    edges of a strap separately if you need to mark both sides.

## Editing an internal seam

Each card in **Internal seams** offers:

| Field | Meaning |
| --- | --- |
| **Label** | Name used in the seam matching picker and printed next to the line on the pattern (e.g. `Strap line`). |
| **Type** | Geometry of the curve: `Line`, `Polyline`, `Spline`, `Arc (2 nodes, radius)`, `Arc through 3 nodes`, `Parabola` or `Catenary`. |
| **Bend radius** | For polylines: rounds internal bends; 0 keeps sharp corners. |
| **Tension** | For splines: 0 looser/rounder, 0.5 natural Catmull-Rom, 1 tighter. |
| **Sag** | For parabola/catenary: signed curvature depth at the midpoint (positive bulges left of the node direction). |
| **Radius / Arc side / Large arc** | For arcs: empty radius = half chord; Left/Right side; major arc > 180°. |
| **Nodes** | Ordered `x` / `y` expressions in project units. Polyline/spline accept arbitrary node counts (**+ Node**, reorder `↑`/`↓`, remove `✕`); fixed types show the required count. |
| **Notches on this seam** | Optional notch marks along the seam (fraction 0–1 or distance in base units, with a label). They are drawn as ticks across the line and can be added by seam matching. |

On the canvas, click an internal seam or a node handle to select it, drag a
handle to move one node, drag the seam line to move the whole seam, and
double-click the seam or a node to open its editor dialog. Arrow keys nudge the
selected seam (`Ctrl/Cmd` = 1/10 of the grid step) and `Delete` removes it.

Nodes support variables, arithmetic expressions, point references such as
`[1].x`, `'OtherPiece'[2].y`, and piece length calls such as `(1, 2, A)` or
`'OtherPiece'(1, 2, A)`, like other numeric fields in the Piece inspector.
Invalid expressions, wrong node counts or invalid curve parameters mark the
piece **invalid** and show an error path such as `internalSeams[0].nodes` or
`internalSeams[0].sag`.

The Feature playground includes a `Strap line` on the curved panel and a
**Strap 3 × 10 cm** piece whose long edge matches the line length:

[Open Feature playground live]({{APP_URL}}?example=feature-playground){ .md-button .md-button--primary }

## Seam matching

Internal seams appear in **Seam matching** in the **A target** / **B target**
selectors together with outline edges and their stitch lengths:

- **Edge … (eN) · length** – an outline stitch edge;
- **Internal seam: Label · length** – an internal seam line by its label.

Any combination can be compared: outline edge ↔ outline edge, outline edge ↔
internal seam (for example a strap edge against a strap line on a panel), or
internal seam ↔ internal seam. Lengths, difference, tolerance and the
matched/mismatch badge work exactly as for outline edges.

![Seam matching with an internal seam and a strap edge](assets/internal-seam-matching.jpg){ .doc-shot }
<p class="doc-caption">Seam matching comparing the curved panel's internal “Strap line” with the long edge of the strap piece; both are 10 cm and match.</p>

**Add matching notches at this fraction** adds a notch at the chosen fraction
to both targets: for an outline edge it creates an `add_notch` post-build
operation, while for an internal seam it adds a notch to the seam's own
**Notches on this seam** list.

## Rendering and exports

- In the Piece preview and Sheet SVG, internal seams are drawn as a distinct
  blue-green/teal dash-dot line (`internal-seam` class) with their label and
  notch ticks; in dark theme they are recoloured for contrast. Line width and
  label size stay constant on screen at any zoom.
- **Sheet appearance** has a checkbox **internal seams** and an **Internal seam
  color** picker. The setting applies to the sheet preview, tiled pages/PDF,
  fabric preview/export and DXF.
- **DXF** exports internal seam polylines and notch ticks on the `SEAM` layer.
- Internal seams transform with the piece through **Rotate**, **Translate**,
  **Mirror**, **Mirror and join half** and piece duplication, and are saved in
  `.myogproj` files (older files without internal seams load with none).

Related: [Piece editor](piece-editor.md) · [Connections](connections.md) ·
[Settings & details](settings-and-details.md) · [Live examples](live-examples.md)
