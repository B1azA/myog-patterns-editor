# myog-patterns editor

A static, browser-only parametric pattern editor for MYOG projects (tents, tarps,
bags and pouches). The editable project lives in TypeScript; geometry is built
by the [myog-patterns](https://github.com/B1azA/myog-patterns) Python library
running inside WebAssembly via [Pyodide](https://pyodide.org/). There is no
backend: hosting is plain static files, suitable for GitHub Pages.

## Features

- **Piece editor** on an SVG grid: named points with numeric or expression
  coordinates, global and per-piece local variables, start point with corner
  radius/allowance, every connection type (`line`, `parabola`, `catenary`,
  `tangent_arc`, `biarc`, `close`) with all library parameters, per-edge
  notches, fold edges, folded hem lines (`Single fold` / `Double fold` presets or
  custom fold widths with automatic cut allowance), labels, holes (polygon or
  closed contour definition),
  post-build operations (notches, darts, mirror, mirror join, rotate, translate,
  rename), free text annotations, metadata, structured quantity and seam
  matching with matching-notch suggestions.
- **Canvas interaction** (Piece, Sheet and Fabric): mouse wheel zooms around the
  cursor, dragging empty canvas or the middle mouse button pans, and `Fit`
  restores the full view. The grid and snapping have separate checkboxes and
  share the grid-step value. Arrow keys move the selected point, sheet instance
  or roll placement by one grid step (`Ctrl`/`Cmd` + arrow = one tenth); the
  same stepping works with `ArrowUp`/`ArrowDown` inside numeric X/Y cells.
  Mouse dragging is clamped to the visible canvas (zoom out or pan to reach
  further); typed Piece point coordinates automatically pan/zoom so the point
  stays visible. Point handles keep constant screen size, and start, last
  connection target, selected and actively dragged points are colour-coded.
  Dragging and arrow nudges move a red/blue ghost immediately and commit after
  release (or a short pause for nudges), keeping one undo step per gesture;
  `Esc` cancels an uncommitted gesture. “Add point” and “Add connection” are
  sticky toggles (connection type can be changed mid-mode) and `Esc` also
  leaves them. Invalid pieces show a live schematic of the current
  points/connections instead of a stale preview.
- **Live preview**: stitch line (dashed red), cut line (black), hem fold lines
  (dotted blue), holes, notches, darts, edge labels and annotations are rendered
  by the real library. Errors
  appear as a non-resizing notice over the canvas while the piece stays
  editable.
- **Sheet**: manually place instances of piece definitions, drag them on the
  sheet or enter exact X/Y/rotation/mirror values (negative X/Y are allowed and
  grow the sheet in all directions around a fixed logical origin), snap to
  grid and to the bounding-box edges/centres of other pieces, rotate with a
  handle (15° snap, hold Shift for free rotation), see ghost outlines while
  dragging/nudging, envelope-overlap warnings and occupied-area statistics. Export SVG, DXF, overview CSV/JSON and tiled print pages with
  registration marks and “Print at 100%” instructions; PDF is produced through
  the browser print dialog.
- **Fabric rolls**: one or more rolls per project with their own width, spacing,
  90° rotation and grainline lock. Automatic shelf layout uses `layout_fabric`
  and expands structured quantities; every placement can then be dragged,
  rotated (with the handle, 0/90/180/270 presets or an arbitrary angle),
  mirrored, moved numerically with ghost previews, added or removed. Per-roll and total consumption, fabric area, material area
  and utilization are shown; roll SVG export is available.
- **Project files** (`.myogproj`, JSON, format `myog-patterns-editor`, version
  1): named points, raw expressions, definitions, instances, rolls, print
  settings and display unit. Loading validates schema, version and references
  with readable paths. Autosave to `localStorage`, in-memory undo/redo.
- **Units**: the project unit (`mm`, `cm`, `in`) is fixed at creation and is
  used for inputs and formulas. The **Display / export** unit can be switched
  freely; only final lengths/areas and labels in previews and exports are
  converted, physical scale stays 1:1.

## Development

Requirements:

- Node.js 24 (Node 22+ should work) and npm
- [uv](https://docs.astral.sh/uv/) for building the Python wheel
- a sibling checkout of `myog-patterns` (by default `../myog-patterns`, or set
  `LIBRARY_DIR=/path/to/myog-patterns` when building assets)
- Playwright Chromium for end-to-end tests (`npx playwright install chromium`)
- `uvx` (comes with `uv`) for building the MkDocs Material documentation site

```bash
npm install
npm run dev          # stages assets + docs, then starts Vite on :5173 (wiki at /wiki/)
npm run build        # static production build in dist/ including /wiki/
npm run preview      # serve dist/ on :4173
npm run check        # svelte-check + TypeScript
npm test             # Vitest unit tests
npm run test:e2e     # builds and runs Playwright end-to-end tests
npm run docs:dev     # live MkDocs preview on :8000 (links point at Vite on :5173)
npm run docs:build   # build the wiki into public/wiki/ (used by dev/build)
npm run docs:capture # regenerate documentation screenshots from the built app
```

The user wiki lives in `docs/` and is built with MkDocs Material
(`mkdocs.yml`, `scripts/mkdocs_hooks.py`, pinned in `scripts/build-docs.mjs`).
It is served as part of the same GitHub Pages deployment under `/wiki/` and
linked from the tab bar via the small **Wiki ↗** button. `docs/assets/` holds
screenshots captured from the real app and the bundled live examples are in
`public/examples/`. Open them in the editor with `?example=stuff-sack` or
`?example=feature-playground`.

`npm run prepare:assets` runs automatically before `dev` and `build`. It builds
`myog-patterns` as a wheel with `uv build --wheel`, copies it to
`public/wheels/`, and stages a pinned Pyodide `314.0.8` runtime plus the
`numpy`, `svgwrite` and `micropip` wheels in `public/pyodide/`. The Python
wheels are cached in `.cache/pyodide/` (downloaded once from the pinned
jsDelivr directory) so the deployed site is self-hosted and works offline after
loading. Both `public/pyodide/` and `public/wheels/` are build artifacts and
git-ignored.

The pinned library version in CI is `LIBRARY_REF` in
`.github/workflows/ci.yml` and `.github/workflows/deploy.yml`. It is currently
the full commit SHA of library `v0.0.16`
(`fd2452a2ce565f2e73f108e9f00a20f821eff4aa`), which works even if tags have not
been pushed yet; you can switch it to a tag name once the tag exists. Bump it
when a newer library commit/tag is pushed.

## Architecture

```
src/
  App.svelte                  top bar, tabs, modals, toasts, keyboard shortcuts
  app.css
  lib/
    state/app.svelte.ts       project state, undo/redo, autosave, engine lifecycle
    project/
      types.ts                project model and worker result types
      schema.ts               Zod schema, cross-reference validation, defaults
      mutations.ts            ID/name generators, factories, duplicate/delete helpers
    units.ts                  unit conversion and formatting helpers
    engine/
      client.ts               main-thread Worker RPC client
      pyodide.worker.ts       loads Pyodide + wheel, dispatches JSON requests
      worker_code.py          Python bridge: project JSON -> myog_patterns -> JSON
    components/
      PieceTab.svelte         canvas, variables, points, connections, inspector
      SheetTab.svelte         manual sheet layout, exports, tiled print modal
      FabricTab.svelte        multiple rolls, auto layout, manual placements
      HintSelect.svelte       accessible dropdown with per-option hints
    examples.ts               manifest of bundled live examples
    hints.ts                  tooltip texts and delegated hint action
scripts/prepare-assets.mjs    wheel + Pyodide asset staging
scripts/build-docs.mjs        MkDocs build into public/wiki
scripts/mkdocs_hooks.py       MkDocs APP_URL token expansion
scripts/capture-docs.mjs      Playwright screenshot capture for docs/assets
docs/                         MkDocs wiki (guide, feature reference, live examples)
public/examples/              bundled .myogproj projects opened with ?example=slug
tests/unit/                   Vitest tests for schema, units, mutations
tests/e2e/                    Playwright smoke/end-to-end tests
```

The browser owns the editable project state. Each worker request sends a plain
JSON snapshot (`evaluateProject`, `evaluateSheet`, `evaluateRoll`,
`autoLayoutRoll`, `sheetSvg`, `sheetDxf`, `sheetTiled`, `sheetOverviewCsv`,
`sheetOverviewJson`, `rollSvg`) and receives JSON only; no Python objects or
proxy state survive between calls. The Python bridge evaluates global/local
variables with `myog_patterns.evaluate_variables`, converts evaluated project
units to the canonical millimetre `PieceSpec` expected by
`myog_patterns.build_from_spec`, and renders previews/exports with the current
display unit. SVG strings are inserted into previews or downloaded as Blobs.

Workflow for a piece definition: the spec pipeline is built with canonical mm
values, then `build_from_spec` applies ordered post-build operations and
annotations. Stale worker responses are ignored by sequence numbers and edits
are debounced. Sheet and roll previews keep their last valid SVG while errors
are shown.

## Project file

`.myogproj` is UTF-8 JSON:

```json
{
  "format": "myog-patterns-editor",
  "version": 1,
  "name": "Untitled project",
  "unit": "cm",
  "displayUnit": "cm",
  "variables": [{ "id": "var_…", "name": "W", "expression": "300" }],
  "pieces": [],
  "sheet": { "title": "Pattern sheet", "settings": {}, "print": {}, "instances": [] },
  "rolls": [],
  "seams": []
}
```

Piece definitions hold local variables, named points (expressions), start,
ordered connections, holes, operations, annotations, library settings and
metadata. Sheet instances and roll placements reference definitions by
`pieceId`; editing a definition updates all instances. Duplicating a piece
creates a new independent definition with fresh nested IDs. Expressions use
the `myog_patterns` arithmetic language: `+ - * / **`, parentheses, unary
minus, `min`, `max`, `abs`, `sqrt`, `sin`, `cos`, `tan` (degrees), `pi`.
Unknown variables, cycles, syntax errors, invalid geometry and missing
references are reported without crashing the editor.

## Deployment (GitHub Pages)

The deploy workflow expects a public repository named
`B1azA/myog-patterns-editor` and checks out the library at the pinned tag:

1. Push `myog-patterns` including the tags `v0.0.3` and `v0.0.4` (the editor
   pins the `v0.0.4` commit SHA, but tags keep releases traceable).
2. Create an empty GitHub repository `B1azA/myog-patterns-editor` and push this
   repository's `main` and tag.
3. In the repository settings open **Pages** and choose **Source: GitHub
   Actions**.
4. The **Deploy GitHub Pages** workflow builds the wheel, stages Pyodide,
   builds with `BASE_PATH=/myog-patterns-editor/` and publishes `dist/`.
   If you use a different repository name, update `BASE_PATH` in
   `.github/workflows/deploy.yml`.

## Known limitations

- PDF is not generated by Python in the browser; use the tiled print view and
  the browser’s “Save as PDF” with 100% scale (registration marks and a unit
  check bar are printed on every page).
- Overlap detection is a bounding-box (envelope) warning, not a true polygon
  intersection test.
- Grainline lock prevents automatic 90° rotation; manual rotation is allowed
  and only warned about.
- A contour hole referencing another piece definition uses that definition’s
  own coordinates as drawn, so its outline must lie inside the piece that owns
  the hole.
- Project unit is intentionally fixed per project; switching **Display /
  export** never rewrites formulas.
- Undo history lives in memory; autosave keeps the latest project snapshot in
  `localStorage`.

## License

Released under the [MIT License](LICENSE).
