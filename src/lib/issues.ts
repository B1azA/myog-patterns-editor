import { connectionTitle } from "./connections";
import type { EvalError, PieceDef, Project, SheetState } from "./project/types";

export interface IssueContext {
  project?: Project | null;
  piece?: PieceDef | null;
  sheet?: SheetState | null;
}

export interface FormattedIssue {
  location: string;
  message: string;
  hint: string;
  rawPath: string;
  rawMessage: string;
  kind: "error" | "warning";
}

export type PathToken = string | number;

export function tokenizePath(path: string): PathToken[] {
  const tokens: PathToken[] = [];
  let index = 0;
  while (index < path.length) {
    const char = path[index];
    if (char === ".") {
      index += 1;
      continue;
    }
    if (char === "[") {
      const end = path.indexOf("]", index);
      if (end < 0) break;
      const inner = path.slice(index + 1, end).trim();
      tokens.push(/^\d+$/.test(inner) ? Number(inner) : inner.replace(/^['"]|['"]$/g, ""));
      index = end + 1;
      continue;
    }
    let end = index;
    while (end < path.length && path[end] !== "." && path[end] !== "[") end += 1;
    const segment = path.slice(index, end);
    tokens.push(/^\d+$/.test(segment) ? Number(segment) : segment);
    index = end;
  }
  return tokens;
}

function levenshtein(a: string, b: string): number {
  const left = a.toLowerCase();
  const right = b.toLowerCase();
  const row = Array.from({ length: right.length + 1 }, (_, idx) => idx);
  for (let i = 1; i <= left.length; i += 1) {
    let previous = row[0];
    row[0] = i;
    for (let j = 1; j <= right.length; j += 1) {
      const temp = row[j];
      row[j] = Math.min(
        row[j] + 1,
        row[j - 1] + 1,
        previous + (left[i - 1] === right[j - 1] ? 0 : 1),
      );
      previous = temp;
    }
  }
  return row[right.length];
}

function closestName(name: string, candidates: string[]): string | null {
  let best: string | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const candidate of candidates) {
    if (!candidate || candidate === name) continue;
    const distance = levenshtein(name, candidate);
    const threshold = Math.max(1, Math.min(3, Math.floor(Math.max(name.length, candidate.length) / 2)));
    if (distance <= threshold && distance < bestDistance) {
      best = candidate;
      bestDistance = distance;
    }
  }
  return best;
}

function quote(value: string): string {
  return `“${value}”`;
}

function pieceLabel(piece: PieceDef | undefined | null): string {
  return piece ? piece.label || piece.name || "Piece" : "Piece";
}

function fieldName(field: string): string {
  const map: Record<string, string> = {
    name: "Name",
    label: "Label",
    title: "Title",
    type: "Type",
    mode: "Mode",
    x: "X coordinate",
    y: "Y coordinate",
    rotation: "Rotation",
    mirror: "Mirror",
    size: "Size",
    color: "Color",
    anchor: "Anchor",
    text: "Text",
    expression: "Expression",
    allowance: "Allowance",
    cornerRadius: "Corner radius",
    cornerAllowance: "Corner allowance",
    radius: "Radius",
    sag: "Sag",
    split: "Split",
    bendRadius: "Bend radius",
    tension: "Tension",
    arcRadius: "Arc radius",
    arcSide: "Arc side",
    arcLarge: "Large arc",
    fold: "Fold edge",
    folds: "Hem folds",
    notches: "Notches",
    value: "Value",
    width: "Width",
    height: "Height",
    depth: "Depth",
    apexX: "Apex X",
    apexY: "Apex Y",
    apexMode: "Apex mode",
    dx: "Horizontal shift",
    dy: "Vertical shift",
    angle: "Angle",
    originX: "Origin X",
    originY: "Origin Y",
    edge: "Edge",
    pieceId: "Piece definition",
    noteId: "Note list",
    toPointId: "Target point",
    toPointIds: "Target points",
    startPoint: "Start point",
    pointId: "Point",
    kind: "Type",
    nodes: "Nodes",
    joinStyle: "Join style",
    miterLimit: "Miter limit",
    tolerance: "Tolerance",
    offsetSide: "Offset side",
    miterUnequalAllowances: "Unequal allowance corners",
    join_style: "Join style",
    miter_limit: "Miter limit",
    offset_side: "Offset side",
    quantity: "Quantity",
    qty: "Quantity text",
    onFold: "Cut on fold",
    material: "Material",
    note: "Note",
    grainline: "Grainline",
    fontSize: "Font size",
    lineHeight: "Line height",
    showTitle: "Show title",
    listStyle: "List style",
    preset: "Paper preset",
    orientation: "Orientation",
    page: "Paper",
    overlap: "Overlap",
    printableMargin: "Printable margin",
    margin: "Margin",
    gap: "Gap",
    showPoints: "Point markers",
    showNotches: "Notches",
    showEdgeLabels: "Edge labels",
    showLengthTable: "Length table",
    showDarts: "Darts",
    showFoldLines: "Hem folds",
    showInternalSeams: "Internal seams",
    calibrationSquare: "Calibration square",
    notchOverhang: "Notch overhang",
    notchColor: "Notch color",
    edgeLabelColor: "Edge label color",
    dartColor: "Dart color",
    stitchColor: "Stitch color",
    cutColor: "Cut color",
    foldColor: "Fold color",
    internalSeamColor: "Internal seam color",
    aPieceId: "First piece",
    bPieceId: "Second piece",
    aEdge: "First edge",
    bEdge: "Second edge",
    aSeamId: "First seam",
    bSeamId: "Second seam",
    fraction: "Notch fraction",
    placements: "Placements",
    items: "Items",
    instances: "Instances",
    notePlacements: "Placed notes",
  };
  if (map[field]) return map[field];
  const spaced = field.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function addPart(parts: string[], value: string | null | undefined): void {
  if (value) parts.push(value);
}

function describePathFromTokens(tokens: PathToken[], context: IssueContext): string {
  let rest = [...tokens];
  const parts: string[] = [];
  let piece = context.piece ?? null;
  let sheet = context.sheet ?? null;
  const project = context.project ?? null;

  const stripLeadingRoot = () => {
    if (rest[0] === "pieces" && rest.length >= 2) {
      const key = rest[1];
      const found =
        project?.pieces.find(
          (item) =>
            (typeof key === "number" ? project.pieces[key] === item : item.id === key || item.name === key),
        ) ?? null;
      const name = found?.label || found?.name || (typeof key === "string" ? key : `Piece ${key + 1}`);
      addPart(parts, `Piece ${quote(name)}`);
      piece = found;
      rest = rest.slice(2);
      return;
    }
    if (rest[0] === "sheet") {
      rest = rest.slice(1);
      return;
    }
    if (rest[0] === "sheets" && rest.length >= 2) {
      const key = rest[1];
      const found = project?.sheets.find(
        (item, idx) => (typeof key === "number" ? idx === key : item.id === key),
      ) ?? sheet;
      const name = found?.title || (typeof key === "number" ? `Sheet ${key + 1}` : "Sheet");
      addPart(parts, `Sheet ${quote(name)}`);
      sheet = found ?? null;
      rest = rest.slice(2);
    }
  };
  stripLeadingRoot();

  while (rest.length > 0) {
    const head = rest[0];
    if (typeof head === "number") {
      rest = rest.slice(1);
      continue;
    }
    if (head === "points" && piece) {
      const index = typeof rest[1] === "number" ? rest[1] : Number(rest[1]);
      const point = Number.isFinite(index) ? piece.points[index] : undefined;
      addPart(parts, `Point ${point?.name || (Number.isFinite(index) ? index + 1 : "")}`);
      rest = rest.slice(2);
      continue;
    }
    if (head === "connections" && piece) {
      const index = typeof rest[1] === "number" ? rest[1] : Number(rest[1]);
      const connection = Number.isFinite(index) ? piece.connections[index] : undefined;
      if (connection) addPart(parts, `Connection ${connectionTitle(index, connection, piece.points)}`);
      else addPart(parts, "Connection");
      rest = rest.slice(2);
      continue;
    }
    if (head === "internalSeams" && piece) {
      const index = typeof rest[1] === "number" ? rest[1] : Number(rest[1]);
      const seam = Number.isFinite(index) ? piece.internalSeams?.[index] : undefined;
      addPart(parts, `Internal seam ${quote(seam?.label || (Number.isFinite(index) ? `Seam ${index + 1}` : "Seam"))}`);
      rest = rest.slice(2);
      continue;
    }
    if (head === "holes" && piece) {
      const index = typeof rest[1] === "number" ? rest[1] : Number(rest[1]);
      const hole = Number.isFinite(index) ? piece.holes[index] : undefined;
      addPart(parts, `Hole ${quote(hole?.label || (Number.isFinite(index) ? `Hole ${index + 1}` : "Hole"))}`);
      rest = rest.slice(2);
      continue;
    }
    if (head === "operations" && piece) {
      const index = typeof rest[1] === "number" ? rest[1] : Number(rest[1]);
      const operation = Number.isFinite(index) ? piece.operations[index] : undefined;
      addPart(parts, `Operation ${Number.isFinite(index) ? index + 1 : ""}${operation ? ` (${operation.type})` : ""}`);
      rest = rest.slice(2);
      continue;
    }
    if (head === "annotations" && piece) {
      const index = typeof rest[1] === "number" ? rest[1] : Number(rest[1]);
      const annotation = Number.isFinite(index) ? piece.annotations[index] : undefined;
      addPart(parts, `Annotation ${quote(annotation?.text || (Number.isFinite(index) ? `Annotation ${index + 1}` : "Annotation"))}`);
      rest = rest.slice(2);
      continue;
    }
    if (head === "localVariables" && piece) {
      const index = typeof rest[1] === "number" ? rest[1] : Number(rest[1]);
      const variable = Number.isFinite(index) ? piece.localVariables[index] : undefined;
      addPart(parts, `Local variable ${quote(variable?.name || (Number.isFinite(index) ? `Variable ${index + 1}` : "Variable"))}`);
      rest = rest.slice(2);
      continue;
    }
    if (head === "variables") {
      const index = typeof rest[1] === "number" ? rest[1] : Number(rest[1]);
      const variable = Number.isFinite(index) ? project?.variables[index] : undefined;
      addPart(parts, `Global variable ${quote(variable?.name || (Number.isFinite(index) ? `Variable ${index + 1}` : "Variable"))}`);
      rest = rest.slice(2);
      continue;
    }
    if (head === "seams") {
      const index = typeof rest[1] === "number" ? rest[1] : Number(rest[1]);
      addPart(parts, `Seam check ${Number.isFinite(index) ? index + 1 : ""}`);
      rest = rest.slice(2);
      continue;
    }
    if (head === "notes") {
      const index = typeof rest[1] === "number" ? rest[1] : Number(rest[1]);
      const note = Number.isFinite(index) ? project?.notes[index] : undefined;
      addPart(parts, `Note ${quote(note?.title || (Number.isFinite(index) ? `List ${index + 1}` : "List"))}`);
      rest = rest.slice(2);
      continue;
    }
    if (head === "rolls") {
      const index = typeof rest[1] === "number" ? rest[1] : Number(rest[1]);
      const roll = Number.isFinite(index) ? project?.rolls[index] : undefined;
      addPart(parts, `Roll ${quote(roll?.name || (Number.isFinite(index) ? `Roll ${index + 1}` : "Roll"))}`);
      rest = rest.slice(2);
      continue;
    }
    if ((head === "instances" || head === "placements") && rest.length >= 2) {
      const key = rest[1];
      const collection = head === "instances" ? sheet?.instances : [];
      const item =
        collection?.find((entry, idx) => (typeof key === "number" ? idx === key : entry.id === key)) ?? null;
      if (item) {
        const targetPiece = project?.pieces.find((entry) => entry.id === item.pieceId);
        addPart(parts, `Placed piece ${quote(pieceLabel(targetPiece))}`);
      } else {
        addPart(parts, "Placement");
      }
      rest = rest.slice(2);
      continue;
    }
    if (head === "notePlacements" && rest.length >= 2) {
      const key = rest[1];
      const placement =
        sheet?.notePlacements.find((entry, idx) => (typeof key === "number" ? idx === key : entry.id === key)) ??
        null;
      const note = placement ? project?.notes.find((entry) => entry.id === placement.noteId) : null;
      addPart(parts, `Placed note ${quote(note?.title || "Note")}`);
      rest = rest.slice(2);
      continue;
    }
    if (head === "nodes" || head === "items" || head === "notches" || head === "folds") {
      const index = typeof rest[1] === "number" ? rest[1] : Number(rest[1]);
      const noun =
        head === "nodes" ? "Node" : head === "items" ? "Item" : head === "notches" ? "Notch" : "Fold";
      addPart(parts, `${noun} ${Number.isFinite(index) ? index + 1 : ""}`);
      rest = rest.slice(2);
      continue;
    }
    if (head === "size" && sheet) {
      addPart(parts, "Sheet size");
      rest = rest.slice(1);
      if (rest.length > 0 && typeof rest[0] === "string") {
        addPart(parts, fieldName(rest[0]));
        rest = rest.slice(1);
      }
      continue;
    }
    if (head === "print" && sheet) {
      addPart(parts, "Print settings");
      rest = rest.slice(1);
      if (rest.length > 0 && typeof rest[0] === "string") {
        addPart(parts, fieldName(rest[0]));
        rest = rest.slice(1);
      }
      continue;
    }
    if (head === "title" && sheet) {
      addPart(parts, "Sheet title");
      rest = rest.slice(1);
      continue;
    }
    if (head === "settings") {
      addPart(parts, rest.length > 1 ? "Settings" : "Settings");
      rest = rest.slice(1);
      // The following field is added below with its friendly field name.
      if (rest.length > 0 && typeof rest[0] === "string") {
        addPart(parts, fieldName(rest[0]));
        rest = rest.slice(1);
      }
      continue;
    }
    if (head === "start") {
      addPart(parts, "Start point");
      rest = rest.slice(1);
      if (rest.length > 0 && typeof rest[0] === "string") {
        addPart(parts, fieldName(rest[0]));
        rest = rest.slice(1);
      }
      continue;
    }
    if (head === "metadata") {
      rest = rest.slice(1);
      if (rest.length > 0 && typeof rest[0] === "string") {
        addPart(parts, fieldName(rest[0]));
        rest = rest.slice(1);
      }
      continue;
    }
    if (head === "style") {
      rest = rest.slice(1);
      if (rest.length > 0 && typeof rest[0] === "string") {
        addPart(parts, fieldName(rest[0]));
        rest = rest.slice(1);
      }
      continue;
    }
    if (typeof head === "string") {
      addPart(parts, fieldName(head));
      // skip an optional index directly after a field (e.g. folds[0])
      if (typeof rest[1] === "number") rest = rest.slice(2);
      else rest = rest.slice(1);
      continue;
    }
    rest = rest.slice(1);
  }
  return parts.join(" · ");
}

export function describePath(path: string | null | undefined, context: IssueContext = {}): string {
  if (!path) return "";
  return describePathFromTokens(tokenizePath(path), context);
}

function variableCandidates(context: IssueContext): string[] {
  return [
    ...(context.project?.variables ?? []).map((item) => item.name),
    ...(context.piece?.localVariables ?? []).map((item) => item.name),
  ].filter(Boolean);
}

function pointCandidates(context: IssueContext, pieceName?: string): string[] {
  const piece = pieceName
    ? context.project?.pieces.find((item) => item.name === pieceName)
    : context.piece;
  return (piece?.points ?? []).map((item) => item.name).filter(Boolean);
}

interface TextTranslation {
  message: string;
  hint: string;
}

export function translateMessage(
  rawMessage: string,
  path: string | null | undefined,
  context: IssueContext = {},
): TextTranslation {
  let raw = (rawMessage ?? "").trim();
  if (path && raw.startsWith(`${path}: `)) raw = raw.slice(path.length + 2).trim();
  // Library/worker prefix such as "Piece 'Panel': ..."
  let piecePrefix = "";
  const pieceMatch = /^Piece '(.+?)':\s*(.*)$/s.exec(raw);
  if (pieceMatch) {
    piecePrefix = `Piece ${quote(pieceMatch[1])}: `;
    raw = pieceMatch[2].trim();
  }
  let expressionText = "";
  const invalidMatch = /^invalid expression '(.*?)':\s*(.*)$/s.exec(raw);
  if (invalidMatch) {
    expressionText = invalidMatch[1];
    raw = invalidMatch[2].trim();
  }

  const candidates = variableCandidates(context);
  let message = "";
  let hint = "";

  const unknownVariable = /^unknown variable '?([^']+)'?$/i.exec(raw);
  if (unknownVariable) {
    const name = unknownVariable[1];
    const suggestion = closestName(name, candidates);
    message = `There is no variable called ${quote(name)}.`;
    hint = suggestion
      ? `Did you mean ${quote(suggestion)}? Check the spelling or create the variable in Global/Local variables.`
      : "Check the spelling or create it in Global/Local variables.";
  } else if (/^function '?([^']+)'? must be called with parentheses/i.test(raw)) {
    const name = /^function '?([^']+)'?/.exec(raw)?.[1] ?? "";
    message = `${quote(name)} is a function and needs parentheses.`;
    hint = `Write ${name}(...), for example ${name}(W).`;
  } else if (/^only these functions are allowed/i.test(raw)) {
    const got = /got '?([^']+)'?/i.exec(raw)?.[1] ?? "";
    message = got ? `${quote(got)} is not a recognized function.` : "This function is not available.";
    hint = "Use arithmetic + - * / ** ( ), or min, max, abs, sqrt, sin, cos, tan and pi.";
  } else if (/^unknown point '?([^']+)'? in reference/i.test(raw) || /^Unknown point '?([^']+)'? in reference/i.test(raw)) {
    const name = /unknown point '?([^']+)'?/i.exec(raw)?.[1] ?? "";
    const suggestion = closestName(name, pointCandidates(context));
    message = `There is no point called ${quote(name)} in this piece.`;
    hint = suggestion
      ? `Did you mean ${quote(suggestion)}? Check the point name or add the point first.`
      : "Check the point name or add the point first.";
  } else if (/^Unknown point '?([^']+)'? on piece '?(.+?)'?$/i.test(raw)) {
    const match = /^Unknown point '?([^']+)'? on piece '?(.+?)'?$/i.exec(raw)!;
    const name = match[1];
    const targetPiece = match[2];
    const suggestion = closestName(name, pointCandidates(context, targetPiece));
    message = `Piece ${quote(targetPiece)} does not have a point called ${quote(name)}.`;
    hint = suggestion
      ? `Did you mean ${quote(suggestion)}? Check the point name in that piece.`
      : "Check the point name in that piece.";
  } else if (/^Unknown piece '?([^']+)'? in expression/i.test(raw)) {
    const name = /Unknown piece '?([^']+)'?/i.exec(raw)?.[1] ?? "";
    const suggestion = closestName(
      name,
      (context.project?.pieces ?? []).map((item) => item.name),
    );
    message = `There is no piece named ${quote(name)}.`;
    hint = suggestion
      ? `Did you mean ${quote(suggestion)}? Use the piece’s technical name from the Piece editor.`
      : "Use the piece’s technical name from the Piece editor.";
  } else if (/^Circular point reference:\s*(.+)$/i.test(raw)) {
    const chain = /^Circular point reference:\s*(.+)$/i.exec(raw)![1];
    message = `This point’s position depends on itself: ${chain}.`;
    hint = "Replace one of these formulas with a number to break the loop.";
  } else if (/^Circular piece length reference:\s*(.+)$/i.test(raw)) {
    const detail = /^Circular piece length reference:\s*(.+)$/i.exec(raw)![1];
    const chain = detail.split(" (")[0];
    if (detail.includes("cannot use its own length in its outline geometry")) {
      message = "This piece cannot use its own outline length in its shape formulas.";
      hint = "Use its own length only in internal seams, notches, annotations or operations, or reference another piece.";
    } else {
      message = `The length references loop back on themselves: ${chain}.`;
      hint = "Break the cycle by referencing a piece that does not depend back on this one.";
    }
  } else if (/syntax error/i.test(raw)) {
    message = "The formula is incomplete or has a typo.";
    hint = "Check parentheses and operators, or type a plain number. Example: W / 2 + 10.";
  } else if (/division by zero/i.test(raw)) {
    message = "The formula divides by zero.";
    hint = "Change the divisor so it is not zero.";
  } else if (/sqrt\(\) argument must be non-negative/i.test(raw)) {
    message = "The square root needs a number that is not negative.";
    hint = "Check the value inside sqrt(...).";
  } else if (/must be finite|not a finite|result is not a finite/i.test(raw)) {
    message = "The result is not a usable number.";
    hint = "Check the formula for division by zero or extremely large powers.";
  } else if (/^function .* takes exactly one argument/i.test(raw)) {
    message = "This function needs exactly one value.";
    hint = "Write it with one value in parentheses, e.g. sqrt(W).";
  } else if (/^min\(\)|^max\(\)/i.test(raw)) {
    message = "min() and max() need at least one value.";
    hint = "Add values in parentheses, e.g. min(W, H).";
  } else if (/cut line self-intersects/i.test(raw)) {
    message = "The seam allowance crosses itself near a corner.";
    hint = "Try a smaller allowance, the Round join style, or a higher miter limit.";
  } else if (/^(.*?):\s*cut line self-intersects/i.test(raw)) {
    message = "The seam allowance crosses itself near a corner.";
    hint = "Try a smaller allowance, the Round join style, or a higher miter limit.";
  } else if (/holes? '(.+?)' and '(.+?)' overlap or are nested/i.test(raw)) {
    const match = /holes? '(.+?)' and '(.+?)' overlap or are nested/i.exec(raw)!;
    message = `Holes ${quote(match[1])} and ${quote(match[2])} overlap or sit inside each other.`;
    hint = "Move or resize one of the holes so they are separate.";
  } else if (/hole '(.+?)' crosses or touches the piece outline/i.test(raw)) {
    const name = /hole '(.+?)'/i.exec(raw)?.[1] ?? "Hole";
    message = `Hole ${quote(name)} crosses or touches the piece outline.`;
    hint = "Move the hole inside the piece or make it smaller.";
  } else if (/hole '(.+?)' is not inside the piece/i.test(raw)) {
    const name = /hole '(.+?)'/i.exec(raw)?.[1] ?? "Hole";
    message = `Hole ${quote(name)} lies outside the piece.`;
    hint = "Move it inside the piece.";
  } else if (/notch at ([\d.-]+) mm is outside edge ([A-Z]+)/i.test(raw)) {
    const match = /notch at ([\d.-]+) mm is outside edge ([A-Z]+)/i.exec(raw)!;
    message = `The notch is past the end of edge ${match[2]}.`;
    hint = "Move it closer to the start of the edge or reduce the distance.";
  } else if (/corner_radius too large: edge (e\d+|e[\d]+)/i.test(raw)) {
    message = "The corner radius is too large for one of the edges.";
    hint = "Reduce the corner radius or make the edge longer.";
  } else if (/Start point does not exist/i.test(raw)) {
    message = "The chosen start point no longer exists.";
    hint = "Choose another point in the Start point section.";
  } else if (/Choose a start point/i.test(raw)) {
    message = "No start point is selected.";
    hint = "Choose a point in the Start point section.";
  } else if (/Choose a target point/i.test(raw)) {
    message = "This connection has no target point.";
    hint = "Choose a target point for the connection.";
  } else if (/Target point does not exist/i.test(raw)) {
    message = "The target point of this connection no longer exists.";
    hint = "Choose another target point.";
  } else if (/add_hole\(\) is only supported on closed pieces/i.test(raw)) {
    message = "Holes can only be added to a closed piece.";
    hint = "Close the outline with a Close connection first, then add the hole.";
  } else if (/Piece definition no longer exists/i.test(raw)) {
    message = "This placement refers to a piece definition that no longer exists.";
    hint = "Remove the placement or choose an existing piece.";
  } else if (/extends outside the fixed sheet and is clipped/i.test(raw)) {
    message = "This item extends past the edge of the fixed sheet; the overflowing part is clipped.";
    hint = "Move it inside the sheet, or use an automatic sheet or larger format.";
  } else if (/^miter_limit must be greater than 1/i.test(raw)) {
    message = "Miter limit must be greater than 1.";
    hint = "A typical value is 4.";
  } else if (/^tolerance must be a positive number of mm/i.test(raw)) {
    message = "Tolerance must be a positive number in millimetres.";
    hint = "A typical value is 0.02.";
  } else if (/^Fold width must be positive/i.test(raw)) {
    message = "Fold width must be greater than zero.";
    hint = "Enter a positive number of formula.";
  } else if (/^Tension must be between 0 and 1/i.test(raw)) {
    message = "Spline tension must be between 0 and 1.";
    hint = "Use 0 for loose, 0.5 for natural, or 1 for tight.";
  } else if (/^split must be strictly between 0 and 1/i.test(raw)) {
    message = "Biarc split must be between 0 and 1.";
    hint = "Use a value such as 0.5.";
  } else if (/^Arc radius must be positive/i.test(raw)) {
    message = "Arc radius must be greater than zero.";
    hint = "Enter a positive radius or leave it empty for automatic radius.";
  } else if (/is required$/i.test(raw)) {
    message = "This value is required.";
    hint = "Enter a number, length or formula.";
  } else if (/^Duplicate point name '?(.+?)'?$/i.test(raw)) {
    const name = /^Duplicate point name '?(.+?)'?$/i.exec(raw)![1];
    message = `Two points are both named ${quote(name)}.`;
    hint = "Give each point a unique name.";
  } else if (/^Point name must not be empty/i.test(raw)) {
    message = "This point needs a name.";
    hint = "Enter a unique point name.";
  } else if (/^Variable name must not be empty/i.test(raw)) {
    message = "This variable needs a name.";
    hint = "Enter a valid name such as seam.";
  } else if (/^Duplicate variable name '?(.+?)'?$/i.test(raw)) {
    const name = /^Duplicate variable name '?(.+?)'?$/i.exec(raw)![1];
    message = `Two variables are both named ${quote(name)}.`;
    hint = "Give each variable a unique name.";
  } else if (/unsupported syntax|only numeric constants|only .* operators are allowed/i.test(raw)) {
    message = "This formula uses something that is not allowed.";
    hint = "Use numbers, variables, + - * / ** ( ) and the listed functions.";
  } else {
    message = raw;
  }
  if (!message) message = "Something in this value could not be evaluated.";
  if (message && !/[.!?…]$/.test(message)) message += ".";
  message = message.charAt(0).toUpperCase() + message.slice(1);
  return { message: piecePrefix + message, hint: hint || "Check the value and try again." };
}

export function formatIssue(
  issue: EvalError | { message: string; path?: string | null },
  context: IssueContext = {},
  kind: "error" | "warning" = "error",
): FormattedIssue {
  const rawMessage = issue.message ?? "";
  const rawPath = issue.path ?? "";
  let path = rawPath;
  let localContext = context;
  if (rawPath.startsWith("sheet.")) {
    path = rawPath.slice("sheet.".length);
  }
  const location = describePath(path, localContext);
  const translated = translateMessage(rawMessage, rawPath, localContext);
  return {
    location,
    message: translated.message,
    hint: translated.hint,
    rawPath,
    rawMessage,
    kind,
  };
}

export function formatWarning(
  message: string,
  context: IssueContext = {},
  kind: "error" | "warning" = "warning",
): FormattedIssue {
  const overlap = /^Bounding boxes overlap:\s*(.+)$/i.exec(message);
  if (overlap) {
    return {
      location: "",
      message: `These pieces overlap: ${overlap[1]}.`,
      hint: "Move them apart if the overlap is not intentional.",
      rawPath: "",
      rawMessage: message,
      kind,
    };
  }
  let location = "";
  let body = message;
  const match = /^(.{1,80}?):\s+(.+)$/s.exec(message);
  if (match) {
    location = match[1];
    body = match[2];
  }
  const translated = translateMessage(body, null, context);
  return {
    location,
    message: translated.message,
    hint: translated.hint,
    rawPath: "",
    rawMessage: message,
    kind,
  };
}

export function formatSchemaError(raw: string, project?: Project | null): FormattedIssue {
  const match = /^([^:]+):\s*(.+)$/s.exec(raw);
  if (!match) {
    const translated = translateMessage(raw, null, { project });
    return {
      location: "",
      message: translated.message,
      hint: translated.hint,
      rawPath: "",
      rawMessage: raw,
      kind: "error",
    };
  }
  const path = match[1];
  const body = match[2];
  const location = describePath(path, { project });
  let translated = translateMessage(body, null, { project, piece: null, sheet: null });
  if (/references missing piece/i.test(body)) {
    const pieceId = /"([^"]+)"/.exec(body)?.[1] ?? "";
    translated = {
      message: `This refers to piece ${quote(pieceId)}, which does not exist in the project.`,
      hint: "Remove or fix this reference — it may come from an older file or manual edits.",
    };
  } else if (/references missing note/i.test(body)) {
    const noteId = /"([^"]+)"/.exec(body)?.[1] ?? "";
    translated = {
      message: `This refers to note list ${quote(noteId)}, which does not exist.`,
      hint: "Remove or fix this placement — the note list may have been deleted.",
    };
  } else if (/references missing point/i.test(body)) {
    const id = /"([^"]+)"/.exec(body)?.[1] ?? "";
    translated = {
      message: `This refers to point ${quote(id)}, which does not exist.`,
      hint: "Choose an existing point or recreate the missing one.",
    };
  } else if (/duplicate.*name/i.test(body)) {
    translated.hint = "Rename one of the items so each name is used only once.";
  } else if (/must be a positive|must be non-negative|Must be a positive/i.test(body)) {
    translated.hint = "Enter a number greater than zero.";
  }
  return {
    location,
    message: translated.message,
    hint: translated.hint,
    rawPath: path,
    rawMessage: raw,
    kind: "error",
  };
}

/** Reveal a DOM element inside an optional collapsed details/panel and flash it. */
export function revealIssueElement(element: HTMLElement | null | undefined): void {
  if (!element) return;
  let details = element.closest("details") as HTMLDetailsElement | null;
  while (details) {
    details.open = true;
    details = details.parentElement?.closest("details") as HTMLDetailsElement | null;
  }
  element.scrollIntoView({ block: "center", behavior: "smooth" });
  const target = (element.closest(".card, .field, .row, .section-body") as HTMLElement | null) ?? element;
  target.classList.remove("issue-flash");
  // Force a reflow so repeated clicks restart the animation.
  void target.offsetWidth;
  target.classList.add("issue-flash");
  window.setTimeout(() => target.classList.remove("issue-flash"), 2200);
  if (element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement) {
    window.setTimeout(() => {
      element.focus({ preventScroll: true });
      if (element instanceof HTMLInputElement && (element.type === "text" || element.type === "number")) element.select();
    }, 80);
  }
}
