# Live examples

These ready-made projects are bundled with the editor. **Open live example**
loads the project directly into the editor (and clears the `?example=` query
parameter afterwards). **Download** saves a `.myogproj` file that you can open
with **Open** or edit as a starting point.

!!! tip "Keep your edits"
    Opening a live example replaces the current project and becomes your
    autosaved project in this browser. Use **Save** to keep your own copy.

## Beginner stuff sack

The finished project from the [Beginner guide](guide-overview.md): a 30 × 40 cm
stuff sack body with rounded bottom corners, 1 cm seam allowances, a 2 × 1 cm
double-fold top hem with fold line, side notches, material/grainline metadata
and quantity 2. It also includes two sheet instances and a fabric roll ready for
**Auto layout**.

[Open live example]({{APP_URL}}?example=stuff-sack){ .md-button .md-button--primary }
[Download stuff-sack.myogproj]({{APP_URL}}examples/stuff-sack.myogproj){ .md-button }

![Beginner stuff sack live example](assets/overview.jpg){ .doc-shot }
<p class="doc-caption">Open the example and try Fit, changing W or H, editing hem folds, or switching to Sheet and Fabric rolls.</p>

What to explore:

- **Points / expressions:** change global `W` from `30` to `32` and watch all
  four points move.
- **Connections:** open the first card and inspect **Hem folds** (`hem`, `hem`);
  the allowance is calculated as their sum and the dotted fold line moves with
  them. Try **Single fold** and back to **Double fold**.
- **Sheet:** two instances at X = 0 and X = 34 cm; toggle **hem folds**, edge
  labels or the length table in Sheet appearance.
- **Fabric rolls:** click **Auto layout** to pack two copies onto the 150 cm
  Silnylon roll.

## Feature playground

A project with three pieces and a seam check showing more advanced features:

1. **Curved tarp panel** – `catenary` top edge, `line` right edge with corner
   radius, multi-point `spline` through three waypoints, `parabola` closing
   edge, a `spline` dart operation, a free annotation and an internal **Strap
   line** (10 cm).
2. **Patch pocket** – a `fold edge` (cut on fold) on top, rounded bottom corners,
   a polygon window hole with its own allowance, a dart operation and a notch.
3. **Strap 3 × 10 cm** – a small strap piece whose 10 cm long edge is matched to
   the curved panel's internal **Strap line** in **Seam matching**.

[Open live example]({{APP_URL}}?example=feature-playground){ .md-button .md-button--primary }
[Download feature-playground.myogproj]({{APP_URL}}examples/feature-playground.myogproj){ .md-button }

![Feature playground curved tarp panel](assets/feature-curved.jpg){ .doc-shot }
<p class="doc-caption">The curved tarp panel: catenary, line with fillet, spline through waypoints and parabola closing edge, with a dart and annotation.</p>

![Feature playground patch pocket](assets/feature-pocket.jpg){ .doc-shot }
<p class="doc-caption">The patch pocket with fold edge, polygon window hole and dart operation in the inspector.</p>

What to explore:

- Select **Curved tarp panel** and open **Connections** to inspect the
  `catenary`, `spline` (three ordered waypoints) and `parabola` parameters.
- Open **Post-build operations** to see the dart (`add_dart`) and move/remove it.
- Select **Patch pocket** and inspect **Holes** (polygon window with allowance
  `0.5`), the fold edge checkbox and the **Post-build operations** dart.
- Open **Free annotations**, change text/size/rotation and watch it move with
  the piece through operations.
- Open **Internal seams** on the curved panel to edit the `Strap line` nodes or
  type, then open **Seam matching** to see the internal seam compared with the
  strap's long edge (matched at 10 cm).

## Example slugs

| Slug | Project |
| --- | --- |
| `stuff-sack` | Beginner stuff sack |
| `feature-playground` | Curved tarp panel, patch pocket, strap + internal seam check |

The URL form is `{{APP_URL}}?example=<slug>`. Downloads live at
`{{APP_URL}}examples/<slug>.myogproj`.
