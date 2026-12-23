# myog-patterns editor

![myog-patterns editor logo](assets/logo.svg){ .hero-logo }

**A browser-only parametric pattern editor for MYOG projects** – tents, tarps,
bags and pouches. The editable project lives in your browser; geometry is built
by the [myog-patterns](https://github.com/B1azA/myog-patterns) Python library
running in WebAssembly through Pyodide. There is no backend and no account.

[Open the editor]({{APP_URL}}){ .md-button .md-button--primary }
[Getting started](getting-started.md){ .md-button }
[Beginner guide](guide-overview.md){ .md-button }
[Live examples](live-examples.md){ .md-button }

![Overview of the Piece editor with the beginner stuff sack example loaded](assets/overview.jpg){ .doc-shot }
<p class="doc-caption">The Piece editor with the finished beginner guide example: stitch line, cut line, dotted hem fold line, points and the inspector.</p>

## What you can do

| Area | Highlights |
| --- | --- |
| **Piece editor** | Parametric points and expressions, global/local variables, start point, ten connection types, per-edge seam allowances, rounded corners, notches, cut-on-fold edges, folded hems with fold lines, holes, post-build operations, annotations, seam matching. |
| **Sheet** | Manual or repeated placement of piece instances, exact X/Y/rotation/mirror fields, drag and rotate handles, snapping guides, overlap warnings, area statistics, tiled printing/PDF and SVG/DXF/CSV/JSON exports. Named notes and checklists can be placed on sheets with per-placement style overrides. |
| **Fabric rolls** | Multiple rolls with width, spacing, 90° rotation and grainline lock, automatic shelf layout with quantities, manual placement edits, consumption and utilization stats, roll SVG export. |
| **Notes & lists** | Named bullet lists and checklists with items, wrapping, font size, line height and colour; placed on sheets with per-sheet style overrides. |
| **Project files** | `.myogproj` JSON files, validation with friendly messages, browser autosave, undo/redo. |

## Documentation map

- **[Getting started](getting-started.md)** – open the editor, understand the layout, hints, units and project files.
- **[Beginner guide](guide-overview.md)** – step-by-step tutorial that drafts a simple stuff sack and uses most of the editor along the way.
- **Feature reference** – [Piece editor](piece-editor.md), [Connections](connections.md), [Settings & details](settings-and-details.md), [Sheet](sheet.md), [Notes & lists](notes.md), [Fabric rolls](fabric.md), [Errors, warnings & help](errors-and-help.md) and [Projects, shortcuts & hints](projects-and-shortcuts.md).
- **[Live examples](live-examples.md)** – open ready-made projects directly in the editor and download them.

!!! tip "Live examples"
    Every example page has an **Open live example** button. It loads a finished
    `.myogproj` project straight into the editor so you can explore the
    features immediately.
