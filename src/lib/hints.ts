export const HINTS: Record<string, string> = {
  // Piece settings & metadata
  pieceName: "Internal technical name used for references in specs, exports and formulas. Changing it does not rename the piece in the drawing.",
  pieceLabel: "Human-readable name printed on the piece, sheet, overview and exports.",
  joinStyle: "How sharp corners of the cut line (seam allowance) are joined: miter extends to a point, bevel cuts the corner, round uses an arc.",
  miterLimit: "Maximum miter length relative to the seam allowance. Corners longer than this limit fall back to bevel so sharp spikes do not appear.",
  pieceTolerance: "Approximation tolerance used when sampling curves and offsetting allowances. Smaller values are more precise but slower.",
  offsetSide: "For open pieces, which side of the stitch line gets the seam allowance: left or right of the travel direction.",
  miterUnequalAllowances: "When adjacent edges have different allowances (for example a folded hem next to a narrow seam), extend both offset lines to their miter intersection instead of joining their ends with a slanted bevel step. The miter limit still applies.",
  qtyText: "Free-text quantity note printed with the piece, for example “Cut 2x” or “Cut 1x fabric, 1x lining”.",
  quantity: "Number of copies included in automatic sheet/fabric layout calculations and overview totals.",
  material: "Optional material note shown inside the piece and in metadata.",
  grainline: "Adds a grainline arrow in this direction. Grainline-locked fabric rolls will not auto-rotate pieces with a grainline.",
  foldMetadata: "Marks the whole piece as cut on fold for metadata and reporting.",
  note: "Optional note shown in the piece metadata block.",
  "cut on fold": "Marks this piece/edge as cut on fold; the cut line is not offset across the fold.",
  "cut on fold edge": "This edge lies on a fold; it is drawn as a fold line and does not get a cut allowance across the fold.",

  // Points / start
  pointName: "Unique name of the point inside this piece. Points are referenced by this name in [name].x / [name].y expressions, 'Piece'[name].x / .y cross-piece references and connection targets.",
  pointX: "X coordinate expression in project units. Use variables, points in this piece as [name].x / [name].y, points in another piece as 'Piece'[name].x / .y, and edge lengths as 'Piece'(point1, point2, edge).",
  pointY: "Y coordinate expression in project units. Use variables, points in this piece as [name].x / [name].y, points in another piece as 'Piece'[name].x / .y, and edge lengths as 'Piece'(point1, point2, edge).",
  Point: "The start point where the chain of connections begins. Changing it changes which corner is first and how close connections return.",
  "Corner radius": "Rounds the corner at this point/edge joint with a circular fillet of this radius. Leave empty for a sharp corner.",
  "Corner allowance": "Seam allowance applied around the rounded corner. Requires a corner radius; empty inherits the edge allowance.",
  "Closed contour piece": "Uses another piece definition as a closed hole contour. Its geometry must fit inside this piece and it cannot contain operations or annotations.",

  // Connections
  connectionType: "Type of the connection edge. Each type has its own geometry and parameters; multi-point types (polyline, spline, arc3) collect several target points into one edge.",
  connectionAllowance: "Seam allowance outside the stitch line for this edge. Set 0 for no allowance.",
  "Allowance": "Seam allowance outside the stitch line for this edge. Set 0 for no allowance.",
  sag: "Curvature depth at the middle of the edge. Positive bulges to the visual left of travel, negative to the right.",
  split: "Position of the joint between the two arcs of a biarc (0–1). 0.5 splits the chord evenly.",
  targetPoint: "The point this connection ends at. The next connection continues from this point.",
  targetPoints: "Ordered waypoints of this multi-point connection. Click more points in Add connection mode or edit the list here.",
  waypoints: "Middle and end points of the arc through 3 points. The start point is the previous connection’s end point.",
  bendRadius: "Radius used to round internal bends of the polyline. 0 keeps sharp corners; corners are joined by the piece join style for the cut line.",
  tension: "Controls how tight the spline is: 0 is looser and rounder, 0.5 is natural Catmull-Rom, 1 is tighter.",
  arcRadius: "Arc radius in project units. Leave empty to use half the distance between the two points (a semicircle). Must be at least half the chord length.",
  arcSide: "Which side of the straight line between the endpoints the circular arc bulges to.",
  arcLarge: "When the radius is larger than half the chord, enables the major arc (more than 180°) instead of the minor arc.",
  arcLargeCheckbox: "When the radius is larger than half the chord, use the major arc (> 180°) instead of the minor arc.",
  useMajorArc: "When the radius is larger than half the chord, use the major arc (> 180°) instead of the minor arc.",
  "Fold edge": "Marks this edge as lying on a fold; it is drawn with fold styling and gets no seam allowance across the fold.",
  "fold edge": "Marks this edge as lying on a fold; the cut allowance is not added across the fold.",
  label: "Optional text label for this item. It is shown in previews, reports and edge tables.",
  "Arc side": "Which side of the straight line between the endpoints the circular arc bulges to.",
  "Large arc": "When radius > half the chord, choose the major arc (> 180°) instead of the minor arc.",
  Radius: "Arc radius. Leave empty for automatic half-distance (semicircle); an explicit value must be at least half the chord.",
  Sag: "Curvature depth at the middle of the edge. Positive values bulge to the visual left of travel, negative to the right.",
  Split: "Position of the joint between the two biarc arcs (0–1). 0.5 splits the chord evenly.",
  Target: "For a close connection, the target is always the piece start point.",
  "Target point": "The point this connection ends at. The next connection continues from this point.",
  Tension: "Spline tightness: 0 looser/rounder, 0.5 natural Catmull-Rom, 1 tighter.",
  "Bend radius": "Radius for rounding internal bends of the polyline. 0 leaves sharp corners.",
  Waypoints: "Middle and end points of the arc through 3 points; the start point is the previous end point.",
  "Target points": "Ordered waypoints of this multi-point connection. Click points in Add connection mode or edit them here.",
  "Notches on this edge": "Notch marks are distributed along the cumulative stitch length of this edge.",
  hemFolds: "Optional folded hem on this edge. Enter fold widths from the cut edge inward; each crease between folds is drawn as a fold line parallel to the edge and the cut allowance becomes the sum of the widths.",
  hemAllowance: "Cut allowance is calculated as the sum of the hem fold widths. Remove all folds to edit the allowance manually.",
  hemFoldWidth: "Width of one fold layer, measured from the cut edge inward. Use positive lengths; expressions and variables are allowed.",
  hemSingleFold: "Set a single folded hem on this edge (1 cm by default). The fold line coincides with the stitch/hem edge.",
  hemDoubleFold: "Set a double-fold hem on this edge (2 × 1 cm by default). Cut allowance becomes the sum of the folds and an internal fold line is drawn between them.",
  hemAddFold: "Add another fold layer to this hem.",

  // Internal seams
  internalSeamDraw: "Draw a sewing or attachment guide curve inside the piece. Click the canvas to place points, Enter or double-click finishes, Esc cancels. Internal seams do not cut or offset the outline.",
  internalSeamsHint: "Internal seam lines mark where another piece, strap or zipper is sewn onto this piece. They appear on the pattern, are exported, and can be compared in Seam matching.",
  internalSeamLabel: "Optional name for this internal seam, e.g. “Strap line”. Used in the seam matching picker and printed on the pattern.",
  internalSeamKind: "Geometry of the internal seam curve. Line, arc, parabola and catenary use two nodes; arc through 3 points uses three; polyline and spline accept any number of nodes.",
  internalSeamNodes: "Nodes of the internal seam in project units. Expressions support variables, [name].x/.y point references, 'Piece'[name].x/.y references into another piece, and (point1, point2, edge) or 'Piece'(point1, point2, edge) path lengths.",
  internalSeamBend: "Rounds internal bends of a polyline seam with this radius. 0 keeps sharp corners.",
  internalSeamTension: "Spline tightness between 0 (loose/round) and 1 (tight); 0.5 is the natural Catmull-Rom spline.",
  internalSeamSag: "Curvature depth of the parabola or catenary seam at the midpoint. Positive bulges to the left of the node direction, negative to the right.",
  internalSeamRadius: "Arc radius in project units. Leave empty for half the chord (semicircle); an explicit radius must be at least half the chord.",
  internalSeamArcSide: "Which side of the straight line from the first to second node the arc bulges to.",
  internalSeamLargeArc: "Use the major arc (> 180°) when the radius is larger than half the chord.",

  // Measure tool (temporary, Piece editor only)
  measure: "Temporarily measure distances on the piece. Click defined points or curves to snap magnetically; distances are the sum of straight segments between clicked points. M toggles the tool, Backspace removes the last point, Esc stops.",
  measureStraight: "Measure the sum of straight-line distances between consecutive clicked points.",
  measureAlong: "Measure arc length along a single continuous curve (cut line, stitch line, hole edge or internal seam). Points that are not on the same curve are rejected.",
  notchMode: "Interpret the notch position as a fraction of the edge stitch length or as a distance from the edge start.",
  notchValueAt: "Position along the edge as a fraction of its stitch length (0 = start, 1 = end).",
  notchValueDistance: "Position along the edge as a distance from the edge start in project units.",
  notchLabel: "Optional label shown next to the notch mark and in reports.",
  "Type": "Select the geometry type of this item.",
  "Fold edge ": "Marks this edge as a fold.",

  // Holes
  "Contour kind": "A hole can be defined by a polygon of points or by reusing another closed piece definition as its contour.",
  "Polygon points": "Hole corners in project units; at least three points are required.",
  "Allowance override": "Overrides the hole contour’s seam allowance. Leave empty to inherit the contour allowance.",
  "Join style override": "Overrides the piece join style for this hole’s cut offset. “inherit” uses the piece setting.",
  "Miter limit override": "Overrides the piece miter limit for this hole’s cut offset. “inherit” uses the piece setting.",
  holePointX: "X coordinate of this hole polygon corner in project units.",
  holePointY: "Y coordinate of this hole polygon corner in project units.",
  holeAddPolygon: "Adds a hole defined by a polygon of coordinates inside this piece.",
  holeAddPiece: "Adds a hole whose contour is copied from another closed piece definition.",

  // Operations
  operationType: "Post-build operation applied to the built outline. Operations run in order from top to bottom.",
  Edge: "Which built edge the operation applies to. Edge letters match the preview labels.",
  "Position mode": "Position along the edge as a fraction (0 = start, 1 = end) or as a distance in project units from the edge start.",
  Value: "Position along the edge: fraction 0–1 or a distance in project units, depending on the position mode.",
  "Position value": "Position along the edge: fraction 0–1 or a distance in project units.",
  Width: "Width of the dart at the edge.",
  Depth: "Distance from the edge to the dart apex, measured inward.",
  "Apex mode": "Define the dart apex either by depth from the edge or by explicit apex X/Y coordinates.",
  "Apex X": "X coordinate of the dart apex in project units.",
  "Apex Y": "Y coordinate of the dart apex in project units.",
  Axis: "Axis of the mirror or mirror-join: x uses a vertical line x = at, y uses a horizontal line y = at.",
  At: "Position of the mirror/mirror-join axis in project units.",
  "Angle": "Rotation angle in degrees, clockwise-positive.",
  "Origin X": "X coordinate of the rotation pivot in project units.",
  "Origin Y": "Y coordinate of the rotation pivot in project units.",
  dx: "Horizontal translation in project units (positive = right).",
  dy: "Vertical translation in project units (positive = down).",
  operationName: "New technical name applied to the piece by the rename operation.",
  "Label (on drawing)": "Label shown on the drawing and in exports.",
  "New operation type": "Choose the kind of post-build operation to add. Operations run in order from top to bottom.",

  // Annotations
  "x": "X position in project units.",
  "y": "Y position in project units.",
  Size: "Text size in project units (height of the annotation glyphs).",
  Rotation: "Rotation angle in degrees, clockwise-positive.",
  Anchor: "Which part of the text sits at the insertion point: start (left), middle, or end (right).",
  annotationText: "Single-line annotation text drawn in final piece coordinates after operations. Select it on the canvas to move/rotate/resize it, or double-click it to edit its text.",
  annotationColor: "Color of the annotation text in the preview and exports.",

  // Seam matching
  "A piece": "First piece definition for the seam comparison.",
  "B piece": "Second piece definition for the seam comparison.",
  "A edge": "Edge of the first piece to compare.",
  "B edge": "Edge of the second piece to compare.",
  "Tolerance": "Allowed stitch-length difference for the seam to be reported as matched.",
  "Notch fraction": "Fraction along both edges (0–1) where matching notches are suggested/added.",
  "Seam target": "Choose an outline edge or an internal seam line to compare. The full stitch length of the chosen target is used.",

  // Sheet
  sheetTitle: "Title shown in the sheet list and printed in the sheet footer.",
  sheetSizeMode: "Automatic grows the sheet around placed pieces. Fixed size keeps a chosen paper format or custom dimensions and clips anything outside the sheet.",
  sheetPreset: "Paper format for a fixed sheet (A4, A0, Letter, Legal, ...). Choosing Custom lets you type any width and height.",
  sheetOrientation: "Portrait or landscape orientation of a fixed sheet format.",
  sheetWidth: "Fixed sheet width in the project base unit.",
  sheetHeight: "Fixed sheet height in the project base unit.",
  Margin: "Empty border around the sheet content on automatic sheets; on fixed sheets it also positions the footer.",
  Gap: "Gap between the content and the footer/calibration block on automatic sheets.",
  "Notch overhang": "How far notch marks extend past the stitch/cut line.",
  "Paper": "Paper size used for tiled printing and PDF pages.",
  Orientation: "Portrait or landscape orientation for tiled print pages.",
  Overlap: "Overlap between neighbouring tiled pages so they can be aligned and taped.",
  "Printable margin": "Unprintable margin inside each tiled page where registration marks are kept safe.",
  "X": "X position of the instance in project units. On an automatic sheet negative values grow the sheet to the left; on a fixed sheet X is measured from the left sheet edge and the overflow is clipped.",
  "Y": "Y position of the instance in project units. On an automatic sheet negative values grow the sheet upward; on a fixed sheet Y is measured from the top sheet edge and the overflow is clipped.",
  Mirror: "Mirrors the piece horizontally about its bounding-box center.",
  "Stitch color": "Color of the dashed stitch line in the sheet SVG and exports.",
  "Cut color": "Color of the solid cut line in the sheet SVG and exports.",
  "Fold color": "Color used for fold edges and fold labels.",
  "Notch color": "Color used for notch marks and notch labels.",
  "Edge label color": "Color used for edge letters and length-table labels.",
  "Dart color": "Color used for dart lines, dart labels and dart fill.",
  "point markers": "Draws small markers and labels at the built piece points on the sheet.",
  "edge labels": "Draws edge letters A, B, C… along the stitch line and includes them in the length table.",
  "length table": "Prints a table of stitch edge lengths, allowances and connection types below each piece.",
  "notches": "Shows notch marks on the sheet preview and exports.",
  "darts": "Shows dart marks and dart labels on the sheet preview and exports.",
  "calibration square": "Prints a 50 mm calibration square and print-scale check in the sheet footer.",
  "hem folds": "Shows internal fold lines for folded hems on the sheet preview and exports.",
  "internal seams": "Shows internal seam guide lines (sewing/attachment marks drawn inside a piece) on the sheet preview and exports.",
  "Internal seam color": "Color of internal seam guide lines, their labels and notch marks in the sheet SVG and exports.",
  "horizontal": "Mirrors the piece horizontally about its bounding-box center.",

  // Notes
  noteTitle: "Heading printed above the list; leave empty to hide it on the sheet.",
  sheetAddNote: "Adds a placed version of a note list to the active sheet. Its style can be overridden directly on the sheet.",

  // Fabric
  rollName: "Display name of the fabric roll; also used as the SVG export title.",
  "Roll width": "Usable width of the fabric roll. Pieces and seams larger than this are rejected.",
  Spacing: "Clearance between pieces and between rows in automatic shelf layout.",
  "allow 90° rotation": "Allows automatic layout to rotate pieces by 90° when it improves packing.",
  "grainline lock": "Prevents automatic layout from rotating pieces that have a grainline set.",
  "X across width": "Position of the placement’s left edge across the roll width in project units.",
  "Y along length": "Position of the placement’s top edge along the roll length in project units.",
  rollInclude: "Selects which piece definitions are included when running Auto layout on this roll.",
  rollIncludePiece: "Include this piece definition in Auto layout on this roll. Its quantity metadata controls how many copies are packed.",

  // Canvas / variables
  grid: "Show or hide the canvas grid. Independent of snapping.",
  snap: "Snap point/placement coordinates to the grid step while dragging.",
  "Grid step": "Grid spacing and body nudge step in project units. Ctrl/Cmd + arrow uses one tenth of this step.",
  panCanvas: "Hold Ctrl/Cmd and drag with the left mouse button to pan the canvas (middle mouse drag also pans). Plain left-drag no longer moves the view.",
  "Zoom out": "Zoom out the canvas.",
  "Zoom in": "Zoom in the canvas.",
  "Fit piece": "Fit the piece into the canvas (F).",
  "Fit sheet": "Fit the sheet into the canvas (F).",
  "Fit roll": "Fit the roll into the canvas (F).",
  addPoint: "Click empty canvas to add points. Stays active until you press Esc or click the button again (P).",
  addConnection: "Adds connections from the latest point. Stays active so you can click several target points; multi-point curves extend the current connection (Enter finishes it, Esc stops) (C).",
  "Display / export": "Display and export unit; only final values and labels are converted. The project base unit is fixed.",
  sheetAddInstance: "Adds a new instance of the chosen piece definition to the sheet.",
  exportSvg: "Download the full sheet as an SVG at 1:1 physical scale.",
  exportDxf: "Download the full sheet as DXF for CAD and cutting tools.",
  exportCsv: "Download a CSV overview of placed pieces, sizes and stitch lengths.",
  exportJson: "Download a JSON overview of the project, placements and measurements.",
  printTiled: "Render tiled pages on the selected paper with registration marks, dashed trim guides with scissors on right/bottom shared edges, and a 1:1 check bar, then print or save as PDF via the browser.",
  autoLayout: "Packs the selected pieces on this roll using the current spacing and rotation settings; replaces current placements (undo restores them) (A).",
  rollAddPiece: "Adds one copy of the chosen piece definition to this roll at the next free position.",
  rollUseAll: "Include every piece definition in Auto layout again.",
  exportRoll: "Export the roll preview as an SVG of the packed placements.",
  "Project name": "Name of the project saved in the .myogproj file.",
  wiki: "Open the user wiki with feature guides, a beginner tutorial and live examples in a new tab.",
  "Variable name": "Name used in expressions. Must be a valid identifier and not start with __.",
  "Variable expression": "Expression or number evaluated for this variable. It may reference other variables; point references and piece length calls belong in piece numeric fields.",
};

export const CONNECTION_TYPE_HINTS: Record<string, string> = {
  line: "Straight line segment between the current point and the target point.",
  parabola: "Parabolic bulge between two points, controlled by a signed sag at the midpoint.",
  catenary: "Catenary (hanging chain) curve between two points, controlled by a signed sag at the midpoint.",
  tangent_arc: "Circular arc tangent to the previous edge at its start; only the target point is needed.",
  biarc: "Two mutually tangent circular arcs joining two points and matching the neighbouring edge tangents.",
  arc: "Circular arc between two points. Leave Radius empty for half the chord (semicircle) or enter a custom radius.",
  polyline: "Multi-point chain of straight segments. Click several points into one edge; optional Bend radius rounds internal corners.",
  spline: "Smooth Catmull-Rom spline passing through all clicked waypoints, controlled by Tension.",
  arc3: "Circular arc passing through the previous point, a middle point and an end point. Pick exactly two points.",
  close: "Straight line returning to the piece start point and closing the outline.",
};

type HintTarget = HTMLElement;

let tooltipEl: HTMLDivElement | null = null;
let activeAnchor: HTMLElement | null = null;

function ensureTooltip(): HTMLDivElement {
  if (!tooltipEl) {
    tooltipEl = document.createElement("div");
    tooltipEl.className = "hint-tooltip";
    tooltipEl.setAttribute("role", "tooltip");
    tooltipEl.style.display = "none";
    document.body.appendChild(tooltipEl);
  }
  return tooltipEl;
}

function placeTooltip(anchor: HTMLElement, text: string): void {
  const tip = ensureTooltip();
  tip.textContent = text;
  tip.style.display = "block";
  tip.style.left = "0px";
  tip.style.top = "0px";
  const rect = anchor.getBoundingClientRect();
  const tipRect = tip.getBoundingClientRect();
  const margin = 8;
  let left = rect.left + rect.width / 2 - tipRect.width / 2;
  left = Math.min(Math.max(margin, left), Math.max(margin, window.innerWidth - tipRect.width - margin));
  let top = rect.top - tipRect.height - 8;
  if (top < margin) top = rect.bottom + 8;
  if (top + tipRect.height > window.innerHeight - margin) {
    top = Math.max(margin, window.innerHeight - tipRect.height - margin);
  }
  tip.style.left = `${Math.round(left)}px`;
  tip.style.top = `${Math.round(top)}px`;
  activeAnchor = anchor;
  const id = tip.id || "app-hint-tooltip";
  tip.id = id;
  anchor.setAttribute("aria-describedby", id);
}

function hideTooltip(): void {
  if (tooltipEl) tooltipEl.style.display = "none";
  if (activeAnchor) {
    if (activeAnchor.getAttribute("aria-describedby") === (tooltipEl?.id ?? "")) {
      activeAnchor.removeAttribute("aria-describedby");
    }
    activeAnchor = null;
  }
}

function normalizeLabel(text: string): { raw: string; base: string } {
  const raw = text.replace(/\s+/g, " ").trim().replace(/[:*]+$/g, "").trim();
  const base = raw.replace(/\s*\([^()]*\)\s*$/g, "").trim();
  return { raw, base };
}

function labelSafeText(element: HTMLElement): string {
  if (element instanceof HTMLLabelElement) {
    const clone = element.cloneNode(true) as HTMLElement;
    clone.querySelectorAll("select, input, textarea, button, option").forEach((node) => node.remove());
    return clone.textContent ?? "";
  }
  return element.textContent ?? "";
}

function resolveElementHint(element: HTMLElement): string {
  const explicit = element.getAttribute("data-hint");
  if (explicit) return explicit;
  if (element instanceof HTMLLabelElement) {
    if (element.htmlFor === "piece-name") return HINTS.pieceName;
    if (element.htmlFor === "piece-label") return HINTS.pieceLabel;
    if (element.htmlFor === "piece-tolerance") return HINTS.pieceTolerance;
    if (element.htmlFor === "piece-join") return HINTS.joinStyle;
    if (element.htmlFor === "piece-miter") return HINTS.miterLimit;
    if (element.htmlFor === "piece-offset") return HINTS.offsetSide;
    if (element.htmlFor === "piece-qty") return HINTS.qtyText;
    if (element.htmlFor === "piece-quantity") return HINTS.quantity;
    if (element.htmlFor === "piece-material") return HINTS.material;
    if (element.htmlFor === "piece-grainline") return HINTS.grainline;
    if (element.htmlFor === "piece-note") return HINTS.note;
    if (element.htmlFor === "roll-name") return HINTS.rollName;
    if (element.htmlFor === "sheet-title") return HINTS.sheetTitle;
  }
  let text = "";
  if (element.matches("input, select, textarea")) {
    text = element.getAttribute("aria-label") ?? "";
  }
  if (!text) text = labelSafeText(element);
  const { raw, base } = normalizeLabel(text);
  if (!raw) return "";
  if (base === "Type") {
    return element.closest(".connection-editor") ? HINTS.connectionType : HINTS.operationType;
  }
  if (base === "Name") return HINTS.operationName;
  return HINTS[raw] ?? HINTS[base] ?? HINTS[base.toLowerCase()] ?? HINTS[raw.toLowerCase()] ?? "";
}

/** Delegated hint action: add once to the app root and labels/fields get hints automatically. */
export function hintScope(node: HTMLElement) {
  let active: HintTarget | null = null;
  let timer: number | null = null;

  const clear = () => {
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
  };
  const hide = () => {
    clear();
    active = null;
    hideTooltip();
  };
  const findTarget = (event: Event): HintTarget | null => {
    const source = event.target;
    if (!(source instanceof Element)) return null;
    const explicit = source.closest("[data-hint]") as HintTarget | null;
    if (explicit && node.contains(explicit) && explicit.getAttribute("data-hint")) return explicit;
    const label = source.closest("label, .field-label") as HintTarget | null;
    if (label && node.contains(label)) return label;
    const field = source.closest(".field");
    if (field) {
      const fieldLabel = field.querySelector("label, .field-label") as HintTarget | null;
      if (fieldLabel && node.contains(fieldLabel)) return fieldLabel;
    }
    if (source.matches("input, select, textarea") && source.getAttribute("aria-label")) {
      return source as HintTarget;
    }
    return null;
  };
  const schedule = (target: HintTarget, delay: number) => {
    const text = resolveElementHint(target);
    if (!text) return;
    if (active === target && tooltipEl?.style.display === "block") return;
    clear();
    hideTooltip();
    active = target;
    timer = window.setTimeout(() => {
      timer = null;
      if (target.isConnected && active === target) placeTooltip(target, text);
    }, delay);
  };
  const onOver = (event: PointerEvent) => {
    const target = findTarget(event);
    if (!target) return;
    if (target === active) return;
    schedule(target, 500);
  };
  const onOut = (event: PointerEvent) => {
    if (!active) return;
    const related = event.relatedTarget;
    if (related instanceof Node && active.contains(related)) return;
    hide();
  };
  const onFocusIn = (event: FocusEvent) => {
    const target = findTarget(event);
    if (target) schedule(target, 200);
  };
  const onFocusOut = () => {
    if (active) hide();
  };
  const onDown = () => hide();
  const onScroll = () => hide();
  const onResize = () => hide();
  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape") hide();
  };

  node.addEventListener("pointerover", onOver);
  node.addEventListener("pointerout", onOut);
  node.addEventListener("focusin", onFocusIn);
  node.addEventListener("focusout", onFocusOut);
  node.addEventListener("pointerdown", onDown);
  window.addEventListener("scroll", onScroll, true);
  window.addEventListener("resize", onResize);
  window.addEventListener("keydown", onKey);

  return () => {
    hide();
    node.removeEventListener("pointerover", onOver);
    node.removeEventListener("pointerout", onOut);
    node.removeEventListener("focusin", onFocusIn);
    node.removeEventListener("focusout", onFocusOut);
    node.removeEventListener("pointerdown", onDown);
    window.removeEventListener("scroll", onScroll, true);
    window.removeEventListener("resize", onResize);
    window.removeEventListener("keydown", onKey);
  };
}

export interface HintOption {
  value: string;
  label: string;
  hint: string;
}

export const JOIN_STYLE_OPTIONS: HintOption[] = [
  { value: "miter", label: "miter", hint: "Extends the offset edges until they meet in a sharp corner (limited by the miter limit)." },
  { value: "bevel", label: "bevel", hint: "Cuts the corner off with a straight segment." },
  { value: "round", label: "round", hint: "Joins the offset edges with a circular arc." },
];

export const OFFSET_SIDE_OPTIONS: HintOption[] = [
  { value: "left", label: "left", hint: "Seam allowance is placed on the left side of the travel direction for open pieces." },
  { value: "right", label: "right", hint: "Seam allowance is placed on the right side of the travel direction for open pieces." },
];

export const GRAINLINE_OPTIONS: HintOption[] = [
  { value: "", label: "none", hint: "Do not draw a grainline arrow. Fabric rolls with grainline lock may auto-rotate this piece." },
  { value: "vertical", label: "vertical", hint: "Draw a vertical grainline arrow through the piece center." },
  { value: "horizontal", label: "horizontal", hint: "Draw a horizontal grainline arrow through the piece center." },
];

export const HOLE_KIND_OPTIONS: HintOption[] = [
  { value: "polygon", label: "Polygon points", hint: "Define the hole as a polygon of explicit X/Y corner points." },
  { value: "piece", label: "Closed piece definition", hint: "Reuse another closed piece definition as the hole contour." },
];

export const HOLE_JOIN_STYLE_OPTIONS: HintOption[] = [
  { value: "", label: "inherit", hint: "Use the piece join style for this hole’s cut offset." },
  ...JOIN_STYLE_OPTIONS,
];

export const OPERATION_TYPE_OPTIONS: HintOption[] = [
  { value: "add_notch", label: "Add notch", hint: "Adds a notch mark on a built edge at a fraction or distance." },
  { value: "add_dart", label: "Add dart", hint: "Cuts a dart into a built edge with a width and depth or explicit apex." },
  { value: "mirror_join", label: "Mirror and join half", hint: "Mirrors the piece across an axis and joins both halves into one outline (for half patterns)." },
  { value: "mirror", label: "Mirror", hint: "Replaces the outline with its mirror image across an axis." },
  { value: "rotate", label: "Rotate", hint: "Rotates the piece around an origin point by the given angle." },
  { value: "translate", label: "Translate", hint: "Moves the piece by dx and dy." },
  { value: "rename", label: "Rename", hint: "Changes the piece technical name and/or drawing label." },
];

export const APEX_MODE_OPTIONS: HintOption[] = [
  { value: "depth", label: "depth", hint: "Place the dart apex inward from the edge by the given depth." },
  { value: "apex", label: "apex coordinates", hint: "Place the dart apex at explicit X/Y coordinates in project units." },
];

export const AXIS_OPTIONS: HintOption[] = [
  { value: "x", label: "x (vertical line x = at)", hint: "Mirror across the vertical line x = at." },
  { value: "y", label: "y (horizontal line y = at)", hint: "Mirror across the horizontal line y = at." },
];

export const ANCHOR_OPTIONS: HintOption[] = [
  { value: "start", label: "start", hint: "The insertion point sits at the start (left) of the text." },
  { value: "middle", label: "middle", hint: "The insertion point sits at the horizontal center of the text." },
  { value: "end", label: "end", hint: "The insertion point sits at the end (right) of the text." },
];

export const ARC_SIDE_OPTIONS: HintOption[] = [
  { value: "left", label: "Left of travel", hint: "The arc bulges to the left of the straight line from start to end." },
  { value: "right", label: "Right of travel", hint: "The arc bulges to the right of the straight line from start to end." },
];

export const INTERNAL_SEAM_TYPE_OPTIONS: HintOption[] = [
  { value: "line", label: "Line", hint: "Straight internal seam line between two nodes." },
  { value: "polyline", label: "Polyline", hint: "Multi-node chain of straight segments; Bend radius can round internal corners." },
  { value: "spline", label: "Spline", hint: "Smooth curve passing through all nodes, controlled by Tension." },
  { value: "arc", label: "Arc (2 nodes, radius)", hint: "Circular arc between two nodes. Leave Radius empty for a semicircle." },
  { value: "arc3", label: "Arc through 3 nodes", hint: "Circular arc through exactly three nodes." },
  { value: "parabola", label: "Parabola", hint: "Parabolic bulge between two nodes, controlled by Sag." },
  { value: "catenary", label: "Catenary", hint: "Hanging-chain curve between two nodes, controlled by Sag." },
];

export const NOTCH_MODE_OPTIONS: HintOption[] = [
  { value: "at", label: "fraction", hint: "Position the notch as a fraction 0–1 of the edge stitch length." },
  { value: "distance", label: "distance", hint: "Position the notch as a distance from the edge start in project units." },
];
