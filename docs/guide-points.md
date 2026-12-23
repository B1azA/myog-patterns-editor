# 2. Points and expressions

## Name the piece

The new project contains one blank piece. In the right panel, at the top under
**Settings & metadata**:

- set **Name (technical)** to `body`,
- set **Label (on drawing)** to `Stuff sack body`.

The technical name is used inside the project; the label is printed on the
preview, sheet and exports.

## Add four corner points

Open the **Points** section in the inspector. Click **+ Point at 0, 0** four
times and set the coordinates:

| Point name | x expression | y expression |
| --- | --- | --- |
| `1` | `0` | `0` |
| `2` | `W` | `0` |
| `3` | `W` | `H` |
| `4` | `0` | `H` |

The canvas uses **y growing downward** and x growing to the right. The four
points form a 30 × 40 cm rectangle starting at the top-left corner.

![Points section with expressions](assets/guide-points.jpg){ .doc-shot }
<p class="doc-caption">Points can use numbers, variables and expressions such as `W` and `H`. Point 1 is the start point.</p>

!!! tip "Adding points on the canvas"
    You can also click **+ Add point** (or press `P`) and click empty canvas to
    add points; the mode stays active until `Esc`. Dragging a handle, arrow
    keys or numeric fields all edit the same coordinates.

## Choose the start point

In the **Start point** section, choose point `1`. The outline will start at the
top-left corner and travel to points 2, 3, 4 and back to 1. Start points are
drawn green, the last connection target amber and the active/selected point red.

## Expressions and point references

- Point coordinates are expressions; `W` and `H` can be changed at any time.
- You can reference other points in expressions using `[name].x` and
  `[name].y`, for example `[1].x + 5` or `[2].y - H / 2`.
- Other pieces can be referenced by technical name, e.g.
  `'patch_pocket'[2].x`. To reuse a stitch length, write
  `'Piece'(point1, point2, edge)`; omitting the piece name uses the current
  piece, e.g. `(1, 2, A) / 2` means half of edge A from point 1 to point 2.
  See [Piece editor](piece-editor.md#cross-piece-references-and-path-length).
- If an expression is invalid or creates a circular reference, the piece
  becomes **invalid** in the inspector and the canvas shows a schematic of the
  current points/connections instead of a stale preview. Messages use friendly
  names such as **Point 3 · X coordinate**, suggest fixes, and offer **Go to
  field**; the raw technical path stays under **Technical details**.

## What you learned

- [Piece editor](piece-editor.md) – points, expressions, handles, modes.
- [Connections](connections.md) – what to add next.

Next: [3. Connections and corners](guide-connections.md).
