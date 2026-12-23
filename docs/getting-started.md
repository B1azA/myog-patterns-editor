# Getting started

## Opening the editor

Open [{{APP_URL}}]({{APP_URL}}) in a modern desktop browser (Chrome, Edge,
Firefox or Safari). The application is a static website; the Python geometry
engine (Pyodide) is downloaded on the first visit and then cached by the
browser. The first load takes a few seconds – the loading screen shows the
progress.

![Fresh editor after loading](assets/getting-started.jpg){ .doc-shot }
<p class="doc-caption">The editor on first launch: project bar and tabs at the top, panels on the left and right, and the canvas in the middle.</p>

## The interface at a glance

1. **Project bar** – project name, fixed project base unit, display/export unit,
   New/Open/Save, Undo/Redo, Shortcuts, the small **Wiki ↗** link to this
   documentation, light/dark theme switch, engine version and autosave status.
2. **Tabs** – switch between **Piece editor**, **Sheets**, **Fabric rolls** and
   **Notes** (`Ctrl/Cmd+Shift+1`, `2`, `3`, `4`). Notes holds named bullet lists
   and checklists that can also be placed on sheets.
3. **Left panel** – context actions and lists: pieces and global variables in
   the Piece editor, sheets and placed items in Sheets, rolls in Fabric rolls,
   note lists in Notes.
4. **Canvas** – grid, preview and interactive handles; the toolbar above it
   holds add-point/add-connection toggles, connection type, zoom/Fit, grid and
   snap controls. On the Sheet, Fabric and Piece canvases, pan with **Ctrl/Cmd +
   left-drag** (or middle mouse drag); double-click points, connections, text,
   seams, holes, pieces, notes and placements to open their editors.
5. **Inspector / right panel** – the selected item's settings: piece metadata,
   points, connections, holes, operations and annotations; sheet settings and
   exports; roll statistics and placements; note list items and styles.

## Units

- The **base unit** (`mm`, `cm` or `in`, shown next to the project name) is
  chosen when a project is created and never changes. All coordinates, lengths
  and formulas are entered in this unit.
- **Display / export** can be switched freely in the top bar. It only changes
  how final values, labels and exports are formatted; physical scale stays 1:1.
- Tips in the UI show the active unit, e.g. `Allowance (cm)`.

## Friendly errors and help

If a value or formula is wrong, the editor names the object and field in plain
language, explains the problem, suggests a fix (including “Did you mean …?” for
typos), and offers **Go to field**. See
[Errors, warnings & help](errors-and-help.md) for details.

## Hints everywhere

Most labels, inputs, buttons and dropdown options have a short explanation:

- hover the mouse over a label, field or button for about **0.5 s**;
- keyboard focus (`Tab`) shows the hint after about **0.2 s**;
- dropdown lists – such as **Connection type** – show a hint for each option
  while you hover or move through them with the arrow keys;
- `Esc`, a click, scrolling or moving away hides the hint immediately.

## Your data and files

- **Autosave** writes the current project to browser `localStorage` after every
  change. Reloading the page restores it automatically. Autosave is local to
  the browser and site address.
- **Save** downloads a `.myogproj` file (or uses the system save dialog when
  available). **Open** loads and validates a `.myogproj` file, reporting
  readable error paths if something is wrong.
- **New** starts a fresh project after choosing its unit. It replaces the
  current project and clears undo history.
- **Undo / Redo** (`Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z` or `Ctrl/Cmd+Y`) cover all
  edits; typing bursts are grouped into one step.

## Try it now

1. Open the [Beginner guide](guide-overview.md) and build a simple stuff sack
   from scratch.
2. Or open a finished project in [Live examples](live-examples.md) and click
   around.

!!! note "Keyboard shortcuts"
    Press `?` or `F1` in the editor to open the shortcut overview. A complete
    list is also in [Projects, shortcuts & hints](projects-and-shortcuts.md).
