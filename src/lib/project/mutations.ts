import { createNote, createPiece, createRoll, createSheet, newId } from "./schema";
export { createNote, createPiece, createRoll, createSheet };
import { mmToUnitExpression } from "../units";
import type {
  AnnotationDef,
  ConnectionDef,
  ConnectionType,
  HoleDef,
  InternalSeamDef,
  InternalSeamNodeDef,
  NoteDef,
  NoteItemDef,
  NotchDef,
  OperationDef,
  OperationType,
  PieceDef,
  PointDef,
  Project,
  RollPlacement,
  SeamCheck,
  SheetNotePlacement,
  SheetState,
  Unit,
  VariableDef,
} from "./types";

export function lettersFor(index: number): string {
  let n = index;
  let text = "";
  do {
    text = String.fromCharCode(65 + (n % 26)) + text;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return text;
}

export function nextPointName(points: PointDef[]): string {
  const used = new Set(points.map((point) => point.name));
  let index = 1;
  while (used.has(String(index))) index += 1;
  return String(index);
}

export function uniquePieceName(project: Project, base?: string): string {
  const used = new Set(project.pieces.map((piece) => piece.name));
  if (base && !used.has(base)) return base;
  let index = 1;
  const prefix = base ?? "piece";
  while (used.has(`${prefix}_${index}`)) index += 1;
  return `${prefix}_${index}`;
}

export function uniqueCopyName(project: Project, original: string): string {
  const used = new Set(project.pieces.map((piece) => piece.name));
  let index = 1;
  while (used.has(`${original}_copy${index === 1 ? "" : index}`)) index += 1;
  return `${original}_copy${index === 1 ? "" : index}`;
}

export function createVariable(): VariableDef {
  return { id: newId("var"), name: "", expression: "" };
}

export function createPoint(piece: PieceDef, x: string, y: string): PointDef {
  return { id: newId("pt"), name: nextPointName(piece.points), x, y };
}

export function createNotch(mode: "at" | "distance" = "at"): NotchDef {
  return { id: newId("notch"), mode, value: mode === "at" ? "0.5" : "0", label: "" };
}

const MULTI_POINT_CONNECTION_TYPES: ConnectionType[] = ["polyline", "spline", "arc3"];

export function isMultiPointConnection(type: ConnectionType): boolean {
  return MULTI_POINT_CONNECTION_TYPES.includes(type);
}

export function createConnection(type: ConnectionType, toPointId: string | null = null): ConnectionDef {
  const target = type === "close" ? null : toPointId;
  return {
    id: newId("conn"),
    type,
    toPointId: target,
    toPointIds: isMultiPointConnection(type) ? (target ? [target] : []) : [],
    allowance: "0",
    cornerRadius: "",
    cornerAllowance: "",
    sag: type === "parabola" || type === "catenary" ? "1" : "",
    split: type === "biarc" ? "0.5" : "",
    bendRadius: type === "polyline" ? "0" : "",
    tension: type === "spline" ? "0.5" : "",
    arcRadius: "",
    arcSide: "left",
    arcLarge: false,
    notches: [],
    fold: false,
    folds: [],
    label: "",
  };
}

export function createHole(unit: Unit, kind: "polygon" | "piece" = "polygon"): HoleDef {
  const defaultSize = Number(mmToUnitExpression(10, unit));
  const half = defaultSize / 2;
  return {
    id: newId("hole"),
    kind,
    points:
      kind === "polygon"
        ? [
            { id: newId("hp"), x: String(-half), y: String(-half) },
            { id: newId("hp"), x: String(half), y: String(-half) },
            { id: newId("hp"), x: String(half), y: String(half) },
            { id: newId("hp"), x: String(-half), y: String(half) },
          ]
        : [],
    pieceId: null,
    allowance: "",
    label: "",
    joinStyle: "",
    miterLimit: "",
  };
}

export function createOperation(type: OperationType, edge = 0): OperationDef {
  switch (type) {
    case "add_notch":
      return { id: newId("op"), type, edge, mode: "at", value: "0.5", label: "" };
    case "add_dart":
      return {
        id: newId("op"),
        type,
        edge,
        mode: "at",
        value: "0.5",
        width: "1",
        apexMode: "depth",
        depth: "2",
        apexX: "",
        apexY: "",
        label: "",
      };
    case "mirror_join":
      return { id: newId("op"), type, axis: "x", at: "0" };
    case "mirror":
      return { id: newId("op"), type, axis: "x", at: "0" };
    case "rotate":
      return { id: newId("op"), type, angle: "90", originX: "0", originY: "0" };
    case "translate":
      return { id: newId("op"), type, dx: "0", dy: "0" };
    case "rename":
      return { id: newId("op"), type, name: "", label: "" };
  }
}

export function createAnnotation(unit: Unit): AnnotationDef {
  return {
    id: newId("ann"),
    text: "Note",
    x: "0",
    y: "0",
    size: mmToUnitExpression(4, unit),
    rotation: "0",
    anchor: "start",
    color: "#222222",
  };
}

export function createInternalSeamNode(x = "0", y = "0"): InternalSeamNodeDef {
  return { id: newId("sn"), x, y };
}

export function createInternalSeam(
  nodes: { x: string; y: string }[] = [],
): InternalSeamDef {
  return {
    id: newId("seamline"),
    label: "",
    kind: "spline",
    nodes: nodes.map((node) => createInternalSeamNode(node.x, node.y)),
    bendRadius: "0",
    tension: "0.5",
    sag: "1",
    arcRadius: "",
    arcSide: "left",
    arcLarge: false,
    notches: [],
  };
}

export function createSeamCheck(project: Project, preferredPieceId?: string): SeamCheck {
  const pieces = project.pieces;
  const a = pieces.find((piece) => piece.id === preferredPieceId) ?? pieces[0];
  const b = pieces.find((piece) => piece.id !== a?.id) ?? a;
  return {
    id: newId("seam"),
    aPieceId: a?.id ?? "",
    aEdge: 0,
    aSeamId: null,
    bPieceId: b?.id ?? "",
    bEdge: 0,
    bSeamId: null,
    tolerance: "0",
    fraction: "0.5",
  };
}

/** Deep-copy a piece definition with fresh IDs, remapping its internal references. */
export function duplicatePieceDefinition(piece: PieceDef, project: Project): PieceDef {
  const copy = structuredClone(piece);
  const pointMap = new Map<string, string>();
  for (const point of copy.points) {
    const id = newId("pt");
    pointMap.set(point.id, id);
    point.id = id;
  }
  copy.start.pointId = copy.start.pointId ? (pointMap.get(copy.start.pointId) ?? null) : null;
  for (const conn of copy.connections) {
    conn.id = newId("conn");
    conn.toPointId = conn.toPointId ? (pointMap.get(conn.toPointId) ?? null) : null;
    if (conn.toPointIds) {
      conn.toPointIds = conn.toPointIds.map((id) => pointMap.get(id) ?? id);
    }
    for (const notch of conn.notches) notch.id = newId("notch");
  }
  for (const seam of copy.internalSeams ?? []) {
    seam.id = newId("seamline");
    for (const node of seam.nodes) node.id = newId("sn");
    for (const notch of seam.notches) notch.id = newId("notch");
  }
  for (const hole of copy.holes) {
    hole.id = newId("hole");
    for (const point of hole.points) point.id = newId("hp");
  }
  for (const op of copy.operations) op.id = newId("op");
  for (const ann of copy.annotations) ann.id = newId("ann");
  for (const variable of copy.localVariables) variable.id = newId("var");
  copy.id = newId("piece");
  copy.name = uniqueCopyName(project, piece.name);
  copy.label = `${piece.label || piece.name} copy`;
  return copy;
}

/** Remove a piece definition and clean every project-level reference to it. */
export function deletePieceFromProject(project: Project, pieceId: string): void {
  project.pieces = project.pieces.filter((piece) => piece.id !== pieceId);
  for (const sheet of project.sheets) {
    sheet.instances = sheet.instances.filter((instance) => instance.pieceId !== pieceId);
  }
  for (const roll of project.rolls) {
    roll.placements = roll.placements.filter((placement) => placement.pieceId !== pieceId);
    if (roll.includePieceIds !== null) {
      roll.includePieceIds = roll.includePieceIds.filter((id) => id !== pieceId);
    }
  }
  project.seams = project.seams.filter((seam) => seam.aPieceId !== pieceId && seam.bPieceId !== pieceId);
  for (const piece of project.pieces) {
    for (const hole of piece.holes) {
      if (hole.pieceId === pieceId) hole.pieceId = null;
    }
  }
}

export function createSheetInstance(pieceId: string, x: number, y: number): Project["sheets"][number]["instances"][number] {
  return { id: newId("si"), pieceId, x, y, rotation: 0, mirror: false };
}

export function uniqueSheetTitle(project: Project, base = "Sheet"): string {
  const used = new Set(project.sheets.map((sheet) => sheet.title));
  let index = 2;
  while (used.has(`${base} ${index}`)) index += 1;
  return `${base} ${index}`;
}

export function duplicateSheetDefinition(sheet: SheetState, project: Project): SheetState {
  const copy = structuredClone(sheet);
  copy.id = newId("sheet");
  copy.title = `${sheet.title || "Sheet"} copy`;
  const used = new Set(project.sheets.map((item) => item.title));
  let suffix = 2;
  while (used.has(copy.title)) {
    copy.title = `${sheet.title || "Sheet"} copy ${suffix}`;
    suffix += 1;
  }
  copy.instances = copy.instances.map((instance) => ({
    ...instance,
    id: newId("si"),
  }));
  return copy;
}

export function createPlacement(pieceId: string, x: number, y: number): RollPlacement {
  return { id: newId("rp"), pieceId, x, y, rotation: 0, mirror: false };
}


export function createNoteItem(text = "", checked = false): NoteItemDef {
  return { id: newId("ni"), text, checked };
}

export function uniqueNoteTitle(project: Project, base = "List"): string {
  const used = new Set(project.notes.map((note) => note.title));
  if (!used.has(base)) return base;
  let index = 2;
  while (used.has(`${base} ${index}`)) index += 1;
  return `${base} ${index}`;
}

export function duplicateNoteDefinition(note: NoteDef, project: Project): NoteDef {
  const copy = structuredClone(note);
  copy.id = newId("note");
  copy.title = `${note.title || "List"} copy`;
  const used = new Set(project.notes.map((item) => item.title));
  let suffix = 2;
  while (used.has(copy.title)) {
    copy.title = `${note.title || "List"} copy ${suffix}`;
    suffix += 1;
  }
  copy.items = copy.items.map((item) => ({ ...item, id: newId("ni") }));
  return copy;
}

export function deleteNoteFromProject(project: Project, noteId: string): void {
  project.notes = project.notes.filter((note) => note.id !== noteId);
  for (const sheet of project.sheets) {
    sheet.notePlacements = sheet.notePlacements.filter((placement) => placement.noteId !== noteId);
  }
}

export function createSheetNotePlacement(noteId: string, x: number, y: number): SheetNotePlacement {
  return { id: newId("snote"), noteId, x, y, rotation: 0, style: {} };
}
