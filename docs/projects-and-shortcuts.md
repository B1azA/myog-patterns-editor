# Projects, shortcuts & hints

## Project files

The editor stores a project as a JSON file with extension `.myogproj`
(`format: "myog-patterns-editor"`, `version: 1`). It contains:

- project name, base unit and display/export unit;
- global variables;
- piece definitions (points, expressions, start point, connections, folds,
  holes, operations, annotations, settings and metadata);
- named note lists / checklists with their items and styles;
- one or more sheets, each with title, size, settings, print options, piece
  instances and placed notes;
- fabric rolls and placements;
- seam checks.

**Save** (`Ctrl/Cmd+S`) downloads the project or opens the browser file picker
when supported. **Open** (`Ctrl/Cmd+O`) validates the file and reports errors
with readable paths if anything is missing or invalid; the current project is
left untouched on error. **New** (`Ctrl/Cmd+Alt+N`) asks for the base unit and
replaces the current project and undo history.

**Autosave** keeps the latest project in browser `localStorage` after every
edit. Reloading restores it; autosave is local to the browser and site address.
Use **Undo/Redo** (`Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z` or `Ctrl/Cmd+Y`) to step
through edits.

Validation errors from the editor and from opening files are written in plain
language with hints, typo suggestions, **Go to field** actions and collapsible
technical details. See [Errors, warnings & help](errors-and-help.md).

### Live examples in the editor

The bundled examples can be opened with the `?example=<slug>` query parameter:

- `?example=stuff-sack` – beginner stuff sack
- `?example=feature-playground` – curved panel, pocket, hole and dart

When an example is loaded, the URL query is cleared and a toast reminds you to
use **Save** if you want to keep a copy. You can also download the `.myogproj`
files from [Live examples](live-examples.md).

## Units

- The **project base unit** (`mm`, `cm`, `in`) is fixed when the project is
  created and is used for all coordinates, lengths and formulas.
- **Display / export** in the top bar can change freely; only final lengths,
  areas, labels and export coordinates are converted. Physical scale is always
  1:1.

## Keyboard shortcuts

Press `?` or `F1` to open the shortcut overview in the editor. Shortcuts are
ignored while typing in inputs/selects (arrow keys in numeric fields keep their
stepping behaviour).

### Project & navigation

| Keys | Action |
| --- | --- |
| `Ctrl/Cmd+S` | Save project |
| `Ctrl/Cmd+O` | Open project |
| `Ctrl/Cmd+Alt+N` | New project |
| `Ctrl/Cmd+Z` | Undo |
| `Ctrl/Cmd+Shift+Z` (or `Ctrl/Cmd+Y`) | Redo |
| `Ctrl/Cmd+Shift+1` / `2` / `3` / `4` | Switch to Piece editor / Sheet / Fabric rolls / Notes |
| `?` (also `F1`) | Show shortcut list |
| `Esc` | Close dialog or cancel mode / uncommitted gesture |

### Canvas (Piece, Sheet, Fabric)

| Keys | Action |
| --- | --- |
| `+` / `=` | Zoom in |
| `-` | Zoom out |
| `F` | Fit view |
| `Ctrl/Cmd` + left-drag | Pan canvas (or middle mouse drag) |
| `G` | Toggle grid |
| `S` | Toggle snapping |
| `[` / `]` | Select previous / next item |
| Arrows | Move selected item by one grid step |
| `Ctrl/Cmd` + Arrows | Move selected item by 1/10 of the grid step |

### Piece editor

| Keys | Action |
| --- | --- |
| `P` | Toggle Add point mode |
| `Shift+P` | Add point at 0, 0 |
| `C` | Toggle Add connection mode |
| `M` | Toggle temporary Measure tool (snaps to points and curves) |
| `T` / `Shift+T` | Next / previous connection type |
| `1`–`9`, `0` | Choose connection type directly (`0` = Close) |
| `Shift+N` | New blank piece |
| `Shift+D` | Duplicate selected piece |
| `Shift+A` | Add free annotation |
| Double-click | Edit point, connection, annotation, internal seam or hole |
| `Delete` / `Backspace` | Delete selected point (unused only), connection, annotation, seam or hole |

### Sheet and Fabric

| Keys | Sheet | Fabric rolls |
| --- | --- | --- |
| `A` | Add instance of first piece | Auto layout pieces on active roll |
| `Shift+D` | Duplicate selected instance | – |
| `Shift+N` | – | Add a new roll |
| `R` / `Shift+R` | Rotate selected instance (or note) ±90° | Rotate selected placement ±90° |

## Numeric fields

Every field that accepts a number or a numeric expression can be stepped from
the keyboard: focus the cell and press `ArrowUp` / `ArrowDown`; hold
`Ctrl`/`Cmd` for one tenth of the step (finer adjustment). Coordinate and length
fields follow the current **grid step**; other fields use their natural step
(for example `0.1` for margins, `1` for rotation, one tenth for dimensionless
factors). Non-numeric expressions such as `W + 1` are left untouched.

## Hints

Hints are available throughout the editor: settings, metadata, form fields,
connection parameters, buttons, colour pickers and dropdown options. Hover a
label or control for about 0.5 s (or focus it with `Tab`) and a tooltip appears
above or below it, flipping automatically to stay on screen. A click, scroll,
`Esc` or moving away hides it. Dropdown options (for example every connection
type) have their own hints.

![Shortcut help modal](assets/shortcuts.jpg){ .doc-shot }
<p class="doc-caption">The shortcut help modal opened with ? / F1. Hints use the same dark tooltip style in both themes.</p>

## Theme and wiki link

Use **Dark theme / Light theme** in the top bar to switch; the choice is saved
in browser storage. The small **Wiki ↗** button next to Shortcuts opens this
documentation in a new tab.

## Privacy and performance

Everything runs locally in the browser. The first load downloads Pyodide and
the Python packages (about 16 MB) from the site itself; later visits use the
browser cache. No project data leaves your machine unless you save or share it.
