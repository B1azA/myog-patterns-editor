# Connections

A piece outline is a chain of connections starting at the **Start point**.
Each connection ends at a target point (or the start point for `close`) and
becomes an edge with a letter: `A`, `B`, `C`, …, `AA`, ….

Each connection card in the inspector controls the connection type, target,
seam allowance, corner rounding, notches, fold settings and labels. The same
editor opens in a modal when you double-click an edge on the canvas.

![Connection type dropdown with option hint](assets/connections-dropdown.jpg){ .doc-shot }
<p class="doc-caption">The connection type dropdown shows a hint for the hovered option (spline). The first connection card shows hem folds and allowance derived from them.</p>

## Connection types

| Type | Geometry | Parameters |
| --- | --- | --- |
| **Line** | Straight segment from the previous point to the target | – |
| **Parabola** | Parabolic bulge between two points | **Sag** (length, signed; positive bulges to the visual left of travel, negative to the right) |
| **Catenary** | Hanging-chain curve between two points | **Sag** (same sign convention as parabola) |
| **Tangent arc** | Circular arc tangent to the previous edge at its start | target point only |
| **Biarc** | Two mutually tangent circular arcs joining the endpoints and matching neighbouring tangents | **Split** 0–1 (default 0.5; position of the joint) |
| **Arc (2 points, radius)** | Circular arc between two points | **Radius** (empty = half chord / semicircle; explicit radius must be ≥ half the chord), **Arc side** (Left/Right of travel), **Large arc (> 180°)** |
| **Polyline (multi-point)** | Chain of straight segments through several targets in one edge | **Bend radius** rounds internal corners (0 = sharp); internal corners also use the piece join style for the cut line |
| **Spline (through points)** | Smooth Catmull-Rom spline through all clicked waypoints | **Tension** 0 (loose) – 1 (tight), default 0.5 |
| **Arc through 3 points** | Circular arc from the previous point through a middle point to an end point | exactly two target points (`mid`, `end`); finishes automatically after the second |
| **Close (return to start)** | Straight line returning to the start point and closing the piece | no target; may also be marked as a fold edge |

### Multi-point connections

`polyline`, `spline` and `arc3` store an ordered list of target points
(`toPointIds`). In Add connection mode each click extends the current curve;
`Enter` finishes it while staying in connection mode, `Esc` stops the mode.
Waypoints can be reordered, removed or added in the connection card. The first
waypoint for `arc3` is the middle point; the closing point is the end.

### Shortcuts

- `T` / `Shift+T` cycle connection types.
- `1`–`9` choose a type directly; `0` chooses `Close`.
- `C` toggles Add connection mode; `P` toggles Add point mode; `Esc` stops modes
  and dependence dialogs.
- Double-click an edge to edit its connection parameters in a modal.

## Per-edge fields

| Field | Meaning |
| --- | --- |
| **Target point / Target points / Waypoints** | The point(s) where the connection ends. Multi-point cards list ordered targets and waypoints. |
| **Allowance** | Seam allowance outside the stitch line for this edge. When hem folds are present, allowance is derived from their sum and read-only. |
| **Label** | Optional text stored with the edge and shown in edge tables and exports. |
| **Corner radius** | Rounds the corner **at the target point** of this connection with a circular fillet. Leave empty for a sharp corner. |
| **Corner allowance** | Seam allowance around that rounded corner; requires a corner radius. Empty inherits the edge allowance. |
| **Fold edge** / **cut on fold edge** | Marks the edge as lying on a fabric fold. Drawn with fold styling and gets no cut allowance across the fold. |
| **Hem folds** | Optional folded hem on this edge; see below. |

### Hem folds

Hem folds mark a folded hem such as “fold the edge under twice by 1 cm”.

- **Fold widths** are positive lengths/expressions listed **from the cut edge
  inward**. Use **Single fold** or **Double fold** presets or build a custom list
  with **+ Fold**, reorder arrows and `✕`.
- The **cut allowance becomes the sum of the fold widths** (the Allowance field
  shows the summed expression and is read-only while folds exist). Remove all
  folds to edit Allowance manually again.
- Each internal crease becomes a **fold line** parallel to the edge, offset from
  the stitch line. For `1 + 1 cm` the cut allowance is 2 cm and the internal
  fold line is 1 cm from the stitch line; the second crease coincides with the
  hem/stitch edge. A single fold has no internal line.
- Fold lines follow rounded corners, filleted corners and curved edges; they are
  joined with the piece join style and form a closed loop when the whole outline
  is hemmed. They appear in sheet/tiled/fabric/DXF exports and can be toggled in
  Sheet appearance.
- Widths may be expressions/variables, e.g. `hem`; invalid or non-positive
  widths report an error path such as `connections[0].folds[1]`.

The example below shows a 2 × 1 cm hem on the top edge and the resulting dotted
fold line:

![Hem folds on the top edge](assets/guide-hem.jpg){ .doc-shot }
<p class="doc-caption">Two fold widths of `hem` on connection #1: the allowance is their sum and an internal fold line appears between the stitch and cut lines.</p>

!!! warning "Fold edge vs. hem folds"
    **Fold edge / cut on fold** means the edge lies on a fold of fabric (for
    half pieces). **Hem folds** mean a folded-under hem with explicit creases
    and fold lines. They are independent and can both be used on one piece.

### Notches

Each connection accepts any number of notches:

- mode **fraction** – position 0–1 along the edge stitch length;
- mode **distance** – position in project units from the edge start;
- optional **label** printed next to the tick.

The notch line is drawn across stitch and cut lines; the sheet setting **notch
overhang** controls how far it extends past the edge.

## Curves: signs and tips

- **Sag sign:** travel direction follows the connection from the current point
  to the target. Positive sag bulges to the visual left of that direction;
  negative sag to the right. Swap the target order or the sign to flip the
  bulge.
- **Arc radius:** leave Radius empty for a semicircle (radius = half chord) and
  toggle **Large arc** only when the radius is larger than half the chord.
- **Polyline bend radius** must fit the segments; too large a radius reports a
  validation error.
- **Spline tension** 0.5 is the natural Catmull-Rom interpolation; values
  closer to 0 are rounder/looser and closer to 1 tighter.

## Live examples

- [Open the beginner stuff sack]({{APP_URL}}?example=stuff-sack) – lines, corner
  radius, double-fold hem, notches.
- [Open the feature playground]({{APP_URL}}?example=feature-playground) –
  catenary, parabola, spline, fold edge, dart and hole.

See [Live examples](live-examples.md) for descriptions and downloads.
