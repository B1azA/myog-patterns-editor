# 3. Connections and corners

Connections chain the points into an outline. Each connection has a type, a
target point and its own seam allowance, label, corner rounding and notches.

## Close the rectangle

1. In the canvas toolbar choose connection type **Line**.
2. Click **Add connection**. The mode is sticky until you press `Esc` or click
   the button again.
3. Add connections from point 1 to points 2, 3 and 4:
   - click the target point on the canvas, or
   - with connection mode active use the **Use as target** button in each
     **Points** card.
4. Change the connection type to **Close (return to start)** and click the start
   point 1 (or **Close here** in the Points panel). The piece closes.

A valid closed piece now shows **valid** in the inspector badge and renders the
preview. Connection cards are titled by edge letter and target, e.g.
`#1 A · line → 2`.

![Connections section with four edges](assets/guide-connections.jpg){ .doc-shot }
<p class="doc-caption">Four connections closing the rectangle. Each card exposes the edge parameters; connection type options have their own hints.</p>

## Set allowances, labels and rounded corners

Edit the connection cards in the **Connections** section:

| Edge | Target | Allowance | Corner radius | Corner allowance | Label |
| --- | --- | --- | --- | --- | --- |
| `#1` top | 2 | leave for hem | – | – | `top hem` |
| `#2` right | 3 | `seam` | `2` | `seam` | `right side` |
| `#3` bottom | 4 | `seam` | `2` | `seam` | `bottom` |
| `#4` close | 1 | `seam` | – | – | `left side` |

- **Allowance** is the seam allowance offset outward from the stitch line to
  the cut line.
- **Corner radius** rounds the corner *at the target point* of that connection.
  Setting it on `#2` and `#3` rounds the two bottom corners of the bag; the
  **Corner allowance** overrides the fillet allowance (here `seam`).
- The corner at the start point would be rounded in the **Start point**
  section (`Start point → Corner radius / Corner allowance`).

!!! tip "Double-click an edge"
    Double-click any edge in the canvas to open its connection editor in a
    modal dialog. `Esc` or a click on the backdrop closes it.

## Many connection types

Besides lines you can pick parabola, catenary, tangent arc, biarc, arc with
explicit radius, multi-point polyline and spline, and arc through 3 points from
the **Connection type** dropdown. Multi-point types collect several clicked
targets into one edge; `Enter` finishes the curve. The full reference, including
all parameters and sign conventions, is on the [Connections](connections.md)
page.

## What you learned

- [Connections](connections.md) – every connection type and parameter.
- [Piece editor](piece-editor.md) – canvas interaction and edge selection.

Next: [4. Hem, notches and metadata](guide-hem-details.md).
