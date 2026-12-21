# 1. Project and variables

## Create the project

1. Click **New** in the top bar.
2. Choose **centimetres (cm)** and click **Create project**.
3. Click the project name in the top bar and rename it to
   `My stuff sack` (optional, it is saved in the project file).

!!! warning "New project replaces the current one"
    Creating a new project clears undo history and replaces the autosaved
    project in this browser.

## Add global variables

Global variables are named values that can be used in any piece of the
project. We will use four of them so the piece is easy to resize later.

In the left panel, under **Global variables**, click **+ Variable** four times
and fill in:

| Name | Expression |
| --- | --- |
| `W` | `30` |
| `H` | `40` |
| `seam` | `1` |
| `hem` | `1` |

![Global variables in the left panel](assets/guide-variables.jpg){ .doc-shot }
<p class="doc-caption">The left panel with global variables and the piece list. The example project uses `W`, `H`, `seam` and `hem`.</p>

Expressions support `+ - * / ** ( )`, `min`, `max`, `abs`, `sqrt`, `sin`,
`cos`, `tan` (degrees) and `pi`, and may reference other variables. All lengths
are in the project base unit (`cm` here). Change `W` to `32` later and the whole
piece follows.

!!! tip "Local variables"
    Each piece can also have **Local variables** in the inspector. They
    override global variables of the same name inside that piece only.

## What you learned

- [Projects, shortcuts & hints](projects-and-shortcuts.md) – project files, units, autosave.
- [Settings & details](settings-and-details.md) – global and local variables in detail.

Next: [2. Points and expressions](guide-points.md).
