# 5. Preview and editing

Before laying the piece out, take a moment to explore the canvas and preview.

## Canvas basics

- **Zoom** with the mouse wheel around the cursor, or with the `−` / `+` buttons
  and the `+` / `-` keys. **Fit** (`F`) fits the whole piece into the canvas.
- **Pan** with **Ctrl/Cmd + left-drag** (anywhere on the canvas) or with the
  middle mouse button. Plain left-drag on empty canvas does not pan, so dragging
  objects never moves the view by accident.
- **Grid** (`G`) and **Snap** (`S`) are independent checkboxes; the number field
  sets the grid step (also the arrow-key nudge step). `Ctrl/Cmd + arrows` move
  by one tenth of the step.
- **Points**: click a handle to select it, drag it to edit both coordinates, or
  use arrow keys. Dragging shows a ghost immediately and commits one undo step
  when released; `Esc` cancels an uncommitted gesture.
- **+ Add point** (`P`) is a sticky mode: click empty canvas to add points.
- **Objects**: click to select, drag to move, and double-click to edit.
  - **Points** open a point editor (name, X/Y, set as start, delete).
  - **Connections** open the connection editor.
  - **Free annotations** show a selection box; drag to move, use the round
    handle to rotate and the corner handle to resize; double-click to edit the
    text, size and colour. They are rendered at real physical size.
  - **Internal seams** and **polygon holes** show draggable node handles and
    curve hit areas; double-click opens their editor.
  - `Delete` / `Backspace` removes the selected unused point, connection,
    annotation, internal seam or hole. Arrow keys nudge the selected object
    (`Ctrl/Cmd` = 1/10 of the grid step).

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
  that collapses or a fold allowance mismatch mark the piece invalid and show a
  friendly error box;
- each error names the object and field in plain words, explains the problem,
  offers a hint and often a **Did you mean …?** suggestion; **Go to field**
  jumps to the affected input and **Technical details** keeps the raw message;
- while a piece is invalid the canvas draws a live schematic of points and
  connections instead of a stale SVG preview;
- non-blocking issues such as a self-intersecting cut line are grouped under
  **Warnings — check these (not blocking)**. See
  [Errors, warnings & help](errors-and-help.md).

**Undo/Redo** are available in the top bar and with `Ctrl/Cmd+Z` /
`Ctrl/Cmd+Shift+Z` (or `Ctrl/Cmd+Y`).

## What you learned

- [Piece editor](piece-editor.md) – complete canvas and preview reference.
- [Settings & details](settings-and-details.md) – validation details and seam matching.

Next: [6. Sheet and printing](guide-sheet.md).
