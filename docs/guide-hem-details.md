# 4. Hem, notches and metadata

## Mark the double-fold top hem

A double-fold hem folds the raw edge under twice. For two 1 cm folds the hem
needs 2 cm of fabric; the first crease is 1 cm away from the stitch/hem line.

1. In connection `#1` (top edge), find **Hem folds**.
2. Click **Double fold**. This creates two fold widths of `1` cm each and
   automatically makes the **Allowance** field read-only with value `1 + 1`.
3. To drive the hem from our variable, replace both **Fold 1** and **Fold 2**
   values with `hem`. The allowance becomes `hem + hem` (2 cm).

![Hem folds controls and fold line in the preview](assets/guide-hem.jpg){ .doc-shot }
<p class="doc-caption">Two fold widths on the top edge: the cut allowance is their sum, and an internal dotted fold line is drawn 1 cm from the stitch line.</p>

How hem folds work:

- **Fold widths are listed from the cut edge inward.** Widths are positive
  lengths or expressions; use **+ Fold** to add more layers, arrows to reorder
  them, and `✕` to remove one.
- The **cut allowance is always the sum of the fold widths.** Remove all folds
  to edit Allowance manually again.
- Each internal crease between folds becomes a **fold line** parallel to the
  edge, following corners, fillets and curves. For `1 + 1 cm`, the fold line is
  1 cm from the stitch line; the second crease coincides with the hem/stitch
  edge. A **Single fold** has no additional internal line because its crease is
  the hem edge itself.
- Fold lines are rendered dotted blue in the preview and on sheet prints; they
  can be toggled with **hem folds** in Sheet appearance.

!!! note "Cut on fold is different"
    The **Fold edge / cut on fold edge** checkbox marks an edge that lies on a
    fabric fold (for half pieces). **Hem folds** are folded hems with explicit
    fold lines. Both can be used on different edges of the same piece.

## Add side notches

Notches help align pieces when sewing. Add one to each side edge:

1. On connection `#2` and `#4`, click **+ Notch**.
2. Keep mode **fraction** and set value `0.5`.
3. Set label `side`.

The notch ticks are drawn across the stitch and cut lines at the middle of each
side edge. Notches can also use `distance` mode in project units and an optional
label.

## Fill in metadata

Still on the piece, under **Settings & metadata**:

| Field | Value |
| --- | --- |
| Qty text | `Cut 2x` |
| Quantity (copies) | `2` |
| Material | `Silnylon` |
| Grainline | `vertical` |
| Note | `Double-fold top hem` |

The structured **Quantity** is used when the piece is repeated by auto layout
and in overview totals; **Qty text** is printed in metadata. The grainline
direction is drawn as an arrow and protects the piece from automatic rotation
when grainline lock is enabled.

Optionally open **Free annotations** and click **+ Annotation**, enter
`Double-fold top hem`, set x `2.5`, y `6`, size `1` and color `#1f6f5c`. The
finished example includes this note on the drawing.

![Settings and metadata panel](assets/settings-metadata.jpg){ .doc-shot }
<p class="doc-caption">Settings & metadata controls the outline algorithm, quantity, material, grainline and printed notes.</p>

## What you learned

- [Connections](connections.md) – hem folds, notches, fold edges and other edge fields.
- [Settings & details](settings-and-details.md) – metadata, annotations, holes and operations.

Next: [5. Preview and editing](guide-preview.md).
