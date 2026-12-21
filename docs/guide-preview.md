# 5. Preview and editing

Before laying the piece out, take a moment to explore the canvas and preview.

## Canvas basics

- **Zoom** with the mouse wheel around the cursor, or with the `−` / `+` buttons
  and the `+` / `-` keys. **Fit** (`F`) fits the whole piece into the canvas.
- **Pan** by dragging empty canvas or with the middle mouse button.
- **Grid** (`G`) and **Snap** (`S`) are independent checkboxes; the number field
  sets the grid step (also the arrow-key nudge step). `Ctrl/Cmd + arrows` move
  by one tenth of the step.
- **Points**: click a handle to select it, drag it to edit both coordinates, or
  use arrow keys. Dragging shows a ghost immediately and commits one undo step
  when released; `Esc` cancels an uncommitted gesture.
- **+ Add point** (`P`) is a sticky mode: click empty canvas to add points.
- **Edges**: click an edge to select it; `Delete` or `Backspace` removes a
  selected unused point or selected connection. Double-click an edge to edit
  its parameters in a modal.

## What the preview shows

- **Stitch line** – dashed red.
- **Cut line** – solid black, offset by each edge's allowance and joined by the
  piece join style.
- **Hem fold lines** – dotted blue lines inside the allowance with a small
  `fold` label.
- **Notches, darts, grainline, holes, edge labels and metadata** – drawn by the
  library directly inside the piece preview.
- **Free annotations** – text placed in final piece coordinates.
- Point handles, labels and preview text stay readable at any zoom: lines keep
  constant screen width and text keeps a constant screen size.

![Dark theme piece preview](assets/piece-dark.jpg){ .doc-shot }
<p class="doc-caption">The same piece in dark theme: the preview colours adapt while the canvas stays readable.</p>

## Checking distances

Click **Measure** (`M`) to temporarily snap to points and curves of the piece
and read segment lengths and the total. Switch between **Straight** and **Along
curve** in the measurement HUD. `Backspace` removes the last point and `Esc`
closes the tool. See [Piece editor](piece-editor.md#measuring-distances).

## Validation and errors

The inspector badge shows **valid** or **invalid**:

- invalid expressions, impossible geometry, a missing start point, a fold line
  that collapses or a fold allowance mismatch mark the piece invalid and show an
  error box with a path;
- while a piece is invalid the canvas draws a live schematic of points and
  connections instead of a stale SVG preview;
- non-blocking issues such as a self-intersecting cut line are reported as
  warnings.

**Undo/Redo** are available in the top bar and with `Ctrl/Cmd+Z` /
`Ctrl/Cmd+Shift+Z` (or `Ctrl/Cmd+Y`).

## What you learned

- [Piece editor](piece-editor.md) – complete canvas and preview reference.
- [Settings & details](settings-and-details.md) – validation details and seam matching.

Next: [6. Sheet and printing](guide-sheet.md).
