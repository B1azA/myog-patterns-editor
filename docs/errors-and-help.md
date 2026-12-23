# Errors, warnings & help

The editor aims to explain problems in plain language instead of showing raw
programmer messages. When something cannot be evaluated, you get four things:

1. **Where** the problem is – named by the object and field, for example
   **Point 2 · X coordinate**, **Connection #1 A · line → 2 · Allowance** or
   **Placed note “Packing list”**.
2. **What is wrong** – a short explanation in normal words.
3. **How to fix it** – a practical hint, including **Did you mean …?**
   suggestions for misspelled variables, points and piece names.
4. **Technical details** – the original path/message hidden in a collapsible
   section for debugging or copying into a bug report.

![Friendly error with a location, hint, Go to field button and technical details](assets/errors-friendly.jpg){ .doc-shot }
<p class="doc-caption">A typical error: the editor identifies the field, explains the typo, suggests the correct variable and offers a Go to field button.</p>

## Errors vs. warnings

| | Errors | Warnings |
| --- | --- | --- |
| Meaning | The piece, sheet or roll cannot be built/previewed yet | Evaluation succeeded, but something deserves a check |
| Appearance | Red box: **This piece can’t be drawn yet** / **This sheet has problems** | Amber box: **Warnings — check these (not blocking)** |
| Export | Blocked for the affected sheet/piece | Export is still allowed |

Typical warnings are overlapping pieces or notes, a piece extending outside a
fixed sheet (the overflowing part is clipped), and a cut line that crosses
itself near a tight concave corner.

## Go to field

Click **Go to field** on an error to jump directly to the control that caused
it. The editor:

- expands the relevant inspector section,
- scrolls the field into view,
- briefly flashes it,
- and focuses the input so you can fix the value immediately.

In the Sheet and Fabric roll tabs it selects the affected placed item first.

## Friendly messages in the editor and on load

The same formatting is used for:

- expressions and geometry errors in the **Piece editor**,
- sheet and tiled print errors,
- fabric roll errors,
- validation errors when opening a project file,
- warnings from the geometry library.

Opening a `.myogproj` file with a problem shows a readable list of issues in a
dialog without replacing your current work. Expand **Technical details** if you
need the exact JSON path.

## Other help in the editor

- Hover any label, input, button or dropdown option for a hint; focus followed
  by a short pause also works.
- Press `?` or `F1` for the searchable keyboard shortcut overview.
- The **Wiki ↗** button in the tab bar opens this documentation.
- Errors about an unknown formula usually include a working example such as
  `W / 2 + 10`; unknown variable/point names include a suggestion when a close
  match exists.
