# Settings, metadata & details

This page covers the inspector sections below **Connections**: piece settings,
metadata, local variables, start point corners, holes, post-build operations,
free annotations and seam matching.

![Settings and metadata section](assets/settings-metadata.jpg){ .doc-shot }
<p class="doc-caption">Settings & metadata: outline algorithm, descriptive fields, quantity and notes.</p>

## Settings & metadata

| Field | What it controls |
| --- | --- |
| **Name (technical)** | Internal identifier used in project references, exports and formulas. Renaming it does not rename the printed label. |
| **Label (on drawing)** | Human-readable name printed on the piece, sheet, overview and exports. |
| **Join style** | How sharp corners of the cut line are joined: `miter` extends to a point, `bevel` cuts the corner, `round` uses an arc. |
| **Miter limit** | Maximum miter length relative to the seam allowance; longer spikes fall back to bevel. |
| **Tolerance (mm)** | Curve sampling/offset approximation tolerance. Smaller is more precise and slower. |
| **Offset side (open pieces)** | Which side of travel gets the seam allowance for open pieces: `left` or `right`. Closed pieces calculate the outward side automatically. |
| **miter unequal allowances at corners** | When adjacent edges have different allowances (for example a wide folded hem next to a narrow seam), extend both offset lines to their miter intersection instead of joining their ends with a slanted bevel step. The miter limit still applies. |
| **Qty text** | Free-text note printed with the piece, e.g. `Cut 2x`. |
| **Quantity (copies)** | Structured number of copies used by automatic sheet/fabric layouts and overview totals. |
| **Material** | Optional material note shown in metadata. |
| **Grainline** | `none`, `vertical` or `horizontal`: draws a grainline arrow; fabric rolls with grainline lock will not auto-rotate a piece that has one. |
| **Fold metadata → cut on fold** | Marks the whole piece as cut on fold for metadata/reporting. |
| **Note** | Optional note printed in the metadata block. |

## Local variables

**Local variables** work like global variables but are scoped to the current
piece and override a global of the same name inside that piece. Use them for
piece-specific measurements without polluting other pieces.

| Field | Meaning |
| --- | --- |
| **Variable name** | Valid identifier; must not start with `__`. |
| **Variable expression** | Number or expression; may reference global/local variables. Point references and piece length calls are intentionally not available in variable expressions. |

Numeric fields in a piece (points, start corners, connections, folds,
notches, internal seams, holes, operations, annotations and settings) also
accept point references `[name].x` / `[name].y`, cross-piece references
`'Piece'[name].x` / `.y` and path length calls `(point1, point2, edge)` or
`'Piece'(point1, point2, edge)`. See
[Piece editor](piece-editor.md#cross-piece-references-and-path-length).

Renaming a variable automatically rewrites every expression that uses it (points, connections, folds, operations, annotations, internal seams, seam checks and other variable expressions). A local variable rename only touches its own piece; renaming a global skips pieces where a local variable shadows the old name. Use the `↑` / `↓` buttons next to each variable to reorder global or local variables without retyping them.

## Start point

| Field | Meaning |
| --- | --- |
| **Point** | Which point starts the connection chain. Changing it changes edge order and where `close` returns. |
| **Corner radius** | Rounds the corner at the start point (closed pieces only). |
| **Corner allowance** | Seam allowance around that rounded start corner; requires a corner radius. |

## Holes

A hole (window) is a closed inner contour inside a closed piece. The hole cut
line is offset **inward** into the hole by its allowance.

- **+ Polygon hole** – enter corner points in project units (at least three
  points). Each corner has `x` and `y` expressions; use **+ Point** / `✕` to
  edit the contour.
- **+ Contour hole** – choose **Closed piece definition** and reference another
  piece definition as the hole contour. That piece must be closed, lie fully
  inside this piece, and cannot have operations or annotations.

Per-hole fields:

| Field | Meaning |
| --- | --- |
| **Contour kind** | `Polygon points` or `Closed piece definition`. |
| **Label** | Optional name shown in the card and exports. |
| **Allowance override** | Overrides the hole contour allowance; empty uses the contour's own allowance. |
| **Join style override** | Overrides the piece join style for this hole's cut offset; `inherit` uses the piece setting. |
| **Miter limit override** | Overrides the piece miter limit for the hole; empty inherits. |

Holes must not cross or touch the outer stitch outline, and multiple holes must
not overlap or nest. Holes are only supported on closed pieces; `mirror_join`
does not combine with holes.

![Patch pocket with a window hole and dart](assets/feature-pocket.jpg){ .doc-shot }
<p class="doc-caption">The Feature playground's patch pocket: a fold edge on top, a polygon window hole with its own allowance, and a dart operation on the right edge.</p>

## Post-build operations

Operations are applied to the built outline in order, top to bottom. Add one by
choosing a type in the dropdown and clicking **+ Add operation**. Reorder with
`↑`/`↓`, remove with `✕`. Edges are referenced by their built index/letter
(including fillet arcs created by corner rounding).

| Operation | Fields / behaviour |
| --- | --- |
| **Add notch** | Edge, position mode (`fraction 0..1` or `distance` in base units), value, optional label. Adds a notch mark to an existing built edge. |
| **Add dart** | Edge, position mode/value, **Width** at the edge, **Apex mode** (`depth` = inward distance from the edge, or `apex coordinates` = explicit Apex X/Y), optional label. The opening must fit on the edge and the apex must lie inside the piece. |
| **Mirror and join half** | Completes an open half piece into a full symmetric closed piece. Axis `x` mirrors across vertical line `x = at`, `y` across horizontal `y = at`. Both open ends must lie on the mirror line. Notches, darts and fold lines are mirrored too. |
| **Mirror** | Replaces the outline with its mirror image across the chosen axis/at. |
| **Rotate** | Rotates the piece around an origin point by an angle in degrees, clockwise-positive. |
| **Translate** | Moves the piece by `dx` and `dy` in project units (right/down positive). |
| **Rename** | Changes the piece technical name and/or label. |

Operations transform notches, darts, annotations and hem fold lines together
with the geometry.

## Free annotations

**Free annotations** are single-line text objects placed in final piece
coordinates after operations.

| Field | Meaning |
| --- | --- |
| **Text** | Annotation contents. |
| **Color** | Text colour; the colour swatch opens the picker. |
| **x / y** | Insertion point in project units. |
| **Size** | Glyph height in project units. |
| **Rotation** | Rotation in degrees (clockwise-positive). |
| **Anchor** | `start` (left edge at the point), `middle` (centred) or `end` (right edge at the point). |

Annotations move with transformed pieces, stay readable when mirrored, expand
piece bounds, and are rendered on sheets, tiled pages, the fabric preview and
DXF `LABEL` text.

## Seam matching

**Seam matching** compares the stitch lengths of two full edges and helps place
matching notches.

1. Click **+ Seam check**.
2. Choose **A piece**, **A edge**, **B piece** and **B edge**.
3. Set **Tolerance** (allowed stitch-length difference) and **Notch fraction**
   (suggested matching notch position, 0–1).
4. The result shows `matched` or `mismatch`, both edge lengths, the difference
   and a message.
5. Click **Add matching notches at this fraction** to add notches to both
   pieces at the chosen fraction.
