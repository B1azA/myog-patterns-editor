import { z } from "zod";
import {
  PROJECT_FORMAT,
  PROJECT_VERSION,
  type NoteDef,
  type NoteItemDef,
  type NoteStyle,
  type NoteStyleOverride,
  type Project,
  type RollState,
  type SheetNotePlacement,
  type SheetSize,
  type SheetSettings,
  type SheetState,
  type Unit,
} from "./types";
import { mmToUnitExpression } from "../units";
import { presetDimensions } from "../sheetSize";

const finiteNumber = z.number().refine(Number.isFinite, { message: "Must be a finite number" });
const nonNegativeNumber = finiteNumber.min(0, "Must be non-negative");
const colorString = z.string().min(1, "Color must not be empty");

const unitSchema = z.enum(["mm", "cm", "in"]);
const axisSchema = z.enum(["x", "y"]);
const joinStyleSchema = z.enum(["miter", "bevel", "round"]);
const connectionTypeSchema = z.enum(["line", "parabola", "catenary", "tangent_arc", "biarc", "arc", "polyline", "spline", "arc3", "close"]);
const anchorSchema = z.enum(["start", "middle", "end"]);

const variableSchema = z
  .object({
    id: z.string().min(1),
    name: z.string(),
    expression: z.string(),
  })
  .strict();

const pointSchema = z
  .object({
    id: z.string().min(1),
    name: z.string(),
    x: z.string(),
    y: z.string(),
  })
  .strict();

const notchSchema = z
  .object({
    id: z.string().min(1),
    mode: z.enum(["at", "distance"]),
    value: z.string(),
    label: z.string(),
  })
  .strict();

const internalSeamKindSchema = z.enum(["line", "polyline", "spline", "arc", "arc3", "parabola", "catenary"]);

const internalSeamNodeSchema = z
  .object({
    id: z.string().min(1),
    x: z.string(),
    y: z.string(),
  })
  .strict();

const internalSeamSchema = z
  .object({
    id: z.string().min(1),
    label: z.string().default(""),
    kind: internalSeamKindSchema.default("spline"),
    nodes: z.array(internalSeamNodeSchema).min(2).default([]),
    bendRadius: z.string().default("0"),
    tension: z.string().default("0.5"),
    sag: z.string().default("1"),
    arcRadius: z.string().default(""),
    arcSide: z.enum(["left", "right"]).default("left"),
    arcLarge: z.boolean().default(false),
    notches: z.array(notchSchema).default([]),
  })
  .strict();

const connectionSchema = z
  .object({
    id: z.string().min(1),
    type: connectionTypeSchema,
    toPointId: z.string().nullable(),
    toPointIds: z.array(z.string().min(1)).optional(),
    allowance: z.string(),
    cornerRadius: z.string(),
    cornerAllowance: z.string(),
    sag: z.string(),
    split: z.string(),
    bendRadius: z.string().optional(),
    tension: z.string().optional(),
    arcRadius: z.string().optional(),
    arcSide: z.enum(["left", "right"]).optional(),
    arcLarge: z.boolean().optional(),
    notches: z.array(notchSchema),
    fold: z.boolean(),
    folds: z.array(z.string()).default([]),
    label: z.string(),
  })
  .strict();

const holePointSchema = z
  .object({
    id: z.string().min(1),
    x: z.string(),
    y: z.string(),
  })
  .strict();

const holeSchema = z
  .object({
    id: z.string().min(1),
    kind: z.enum(["polygon", "piece"]),
    points: z.array(holePointSchema),
    pieceId: z.string().nullable(),
    allowance: z.string(),
    label: z.string(),
    joinStyle: z.union([joinStyleSchema, z.literal("")]),
    miterLimit: z.string(),
  })
  .strict();

const addNotchSchema = z
  .object({
    id: z.string().min(1),
    type: z.literal("add_notch"),
    edge: z.number().int().min(0),
    mode: z.enum(["at", "distance"]),
    value: z.string(),
    label: z.string(),
  })
  .strict();

const addDartSchema = z
  .object({
    id: z.string().min(1),
    type: z.literal("add_dart"),
    edge: z.number().int().min(0),
    mode: z.enum(["at", "distance"]),
    value: z.string(),
    width: z.string(),
    apexMode: z.enum(["depth", "apex"]),
    depth: z.string(),
    apexX: z.string(),
    apexY: z.string(),
    label: z.string(),
  })
  .strict();

const mirrorJoinSchema = z
  .object({
    id: z.string().min(1),
    type: z.literal("mirror_join"),
    axis: axisSchema,
    at: z.string(),
  })
  .strict();

const mirrorSchema = z
  .object({
    id: z.string().min(1),
    type: z.literal("mirror"),
    axis: axisSchema,
    at: z.string(),
  })
  .strict();

const rotateSchema = z
  .object({
    id: z.string().min(1),
    type: z.literal("rotate"),
    angle: z.string(),
    originX: z.string(),
    originY: z.string(),
  })
  .strict();

const translateSchema = z
  .object({
    id: z.string().min(1),
    type: z.literal("translate"),
    dx: z.string(),
    dy: z.string(),
  })
  .strict();

const renameSchema = z
  .object({
    id: z.string().min(1),
    type: z.literal("rename"),
    name: z.string(),
    label: z.string(),
  })
  .strict();

const operationSchema = z.discriminatedUnion("type", [
  addNotchSchema,
  addDartSchema,
  mirrorJoinSchema,
  mirrorSchema,
  rotateSchema,
  translateSchema,
  renameSchema,
]);

const annotationSchema = z
  .object({
    id: z.string().min(1),
    text: z.string(),
    x: z.string(),
    y: z.string(),
    size: z.string(),
    rotation: z.string(),
    anchor: anchorSchema,
    color: colorString,
  })
  .strict();

const pieceSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1, "Piece name is required"),
    label: z.string(),
    localVariables: z.array(variableSchema),
    points: z.array(pointSchema),
    start: z
      .object({
        pointId: z.string().nullable(),
        cornerRadius: z.string(),
        cornerAllowance: z.string(),
      })
      .strict(),
    connections: z.array(connectionSchema),
    internalSeams: z.array(internalSeamSchema).default([]),
    holes: z.array(holeSchema),
    operations: z.array(operationSchema),
    annotations: z.array(annotationSchema),
    settings: z
      .object({
        joinStyle: joinStyleSchema,
        miterLimit: z.string(),
        tolerance: z.string(),
        offsetSide: z.enum(["left", "right"]),
        miterUnequalAllowances: z.boolean().default(false),
      })
      .strict(),
    metadata: z
      .object({
        qty: z.string(),
        quantity: z.number().int().min(1, "Quantity must be a positive integer"),
        onFold: z.boolean(),
        material: z.string(),
        note: z.string(),
        grainline: z.union([z.enum(["vertical", "horizontal"]), z.literal("")]),
      })
      .strict(),
  })
  .strict();

const sheetSettingsSchema = z
  .object({
    margin: nonNegativeNumber,
    gap: nonNegativeNumber,
    showPoints: z.boolean(),
    showNotches: z.boolean(),
    notchColor: colorString,
    notchOverhang: nonNegativeNumber,
    showEdgeLabels: z.boolean(),
    edgeLabelColor: colorString,
    showLengthTable: z.boolean(),
    showDarts: z.boolean(),
    showFoldLines: z.boolean().default(true),
    showInternalSeams: z.boolean().default(true),
    internalSeamColor: colorString.default("#0f766e"),
    dartColor: colorString,
    calibrationSquare: z.boolean(),
    stitchColor: colorString,
    cutColor: colorString,
    foldColor: colorString,
  })
  .strict();

const sheetInstanceSchema = z
  .object({
    id: z.string().min(1),
    pieceId: z.string().min(1),
    x: finiteNumber,
    y: finiteNumber,
    rotation: finiteNumber,
    mirror: z.boolean(),
  })
  .strict();

const noteListStyleSchema = z.enum(["bullets", "checklist"]);

const noteItemSchema = z
  .object({
    id: z.string().min(1),
    text: z.string(),
    checked: z.boolean().default(false),
  })
  .strict();

const noteStyleSchema = z
  .object({
    listStyle: noteListStyleSchema,
    fontSize: z.number().refine((value) => Number.isFinite(value) && value > 0, {
      message: "Note font size must be a positive number",
    }),
    width: z.number().refine((value) => Number.isFinite(value) && value > 0, {
      message: "Note width must be a positive number",
    }),
    lineHeight: z.number().refine((value) => Number.isFinite(value) && value > 0, {
      message: "Note line height must be a positive number",
    }),
    color: colorString,
    showTitle: z.boolean(),
  })
  .strict();

const noteSchema = z
  .object({
    id: z.string().min(1),
    title: z.string(),
    items: z.array(noteItemSchema),
    style: noteStyleSchema,
  })
  .strict();

const noteStyleOverrideSchema = z
  .object({
    listStyle: noteListStyleSchema.optional(),
    fontSize: z
      .number()
      .refine((value) => Number.isFinite(value) && value > 0, {
        message: "Note font size must be a positive number",
      })
      .optional(),
    width: z
      .number()
      .refine((value) => Number.isFinite(value) && value > 0, {
        message: "Note width must be a positive number",
      })
      .optional(),
    lineHeight: z
      .number()
      .refine((value) => Number.isFinite(value) && value > 0, {
        message: "Note line height must be a positive number",
      })
      .optional(),
    color: colorString.optional(),
    showTitle: z.boolean().optional(),
  })
  .strict();

const sheetNotePlacementSchema = z
  .object({
    id: z.string().min(1),
    noteId: z.string().min(1),
    x: finiteNumber,
    y: finiteNumber,
    rotation: finiteNumber,
    style: noteStyleOverrideSchema.default({}),
  })
  .strict();

const sheetSizeSchema = z
  .object({
    mode: z.enum(["auto", "fixed"]),
    preset: z.string().min(1),
    orientation: z.enum(["portrait", "landscape"]),
    width: z.number().refine((value) => Number.isFinite(value) && value > 0, {
      message: "Sheet width must be a positive number",
    }),
    height: z.number().refine((value) => Number.isFinite(value) && value > 0, {
      message: "Sheet height must be a positive number",
    }),
  })
  .strict();

const sheetSchema = z
  .object({
    id: z.string().min(1),
    title: z.string(),
    size: sheetSizeSchema,
    settings: sheetSettingsSchema,
    print: z
      .object({
        page: z.string().min(1),
        orientation: z.enum(["portrait", "landscape"]),
        overlap: nonNegativeNumber,
        printableMargin: nonNegativeNumber,
      })
      .strict(),
    instances: z.array(sheetInstanceSchema),
    notePlacements: z.array(sheetNotePlacementSchema).default([]),
  })
  .strict();

const rollPlacementSchema = z
  .object({
    id: z.string().min(1),
    pieceId: z.string().min(1),
    x: nonNegativeNumber,
    y: nonNegativeNumber,
    rotation: finiteNumber,
    mirror: z.boolean(),
  })
  .strict();

const rollSchema = z
  .object({
    id: z.string().min(1),
    name: z.string(),
    width: z.number().refine((value) => Number.isFinite(value) && value > 0, {
      message: "Roll width must be a positive number",
    }),
    spacing: nonNegativeNumber,
    allowRotation: z.boolean(),
    lockGrainline: z.boolean(),
    includePieceIds: z.array(z.string().min(1)).nullable(),
    placements: z.array(rollPlacementSchema),
  })
  .strict();

const seamSchema = z
  .object({
    id: z.string().min(1),
    aPieceId: z.string().min(1),
    aEdge: z.number().int().min(0),
    aSeamId: z.string().nullable().default(null),
    bPieceId: z.string().min(1),
    bEdge: z.number().int().min(0),
    bSeamId: z.string().nullable().default(null),
    tolerance: z.string(),
    fraction: z.string(),
  })
  .strict();

export const projectSchema = z
  .object({
    format: z.literal(PROJECT_FORMAT),
    version: z.literal(PROJECT_VERSION),
    name: z.string(),
    unit: unitSchema,
    displayUnit: unitSchema,
    variables: z.array(variableSchema),
    pieces: z.array(pieceSchema),
    notes: z.array(noteSchema).default([]),
    sheets: z.array(sheetSchema).min(1, "At least one sheet is required"),
    rolls: z.array(rollSchema),
    seams: z.array(seamSchema),
  })
  .strict();

function uniqueCheck<T>(items: T[], key: (item: T) => string) {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const item of items) {
    const value = key(item);
    if (seen.has(value)) duplicates.add(value);
    seen.add(value);
  }
  return [...duplicates];
}

const VARIABLE_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

function validateVariableNames(vars: { name: string }[], base: string, errors: string[]): void {
  for (const [index, variable] of vars.entries()) {
    if (!VARIABLE_RE.test(variable.name)) {
      errors.push(`${base}[${index}].name: "${variable.name}" is not a valid variable name`);
    }
  }
  for (const name of uniqueCheck(vars, (variable) => variable.name)) {
    errors.push(`${base}: duplicate variable name "${name}"`);
  }
}

export function crossReferenceErrors(project: Project): string[] {
  const errors: string[] = [];
  validateVariableNames(project.variables, "variables", errors);
  const pieceIds = new Set(project.pieces.map((piece) => piece.id));
  for (const piece of project.pieces) {
    const base = `pieces.${piece.name || piece.id}`;
    validateVariableNames(piece.localVariables, `${base}.localVariables`, errors);
    for (const [index, point] of piece.points.entries()) {
      if (!point.name.trim()) errors.push(`${base}.points[${index}].name: Point name must not be empty`);
    }
    for (const name of uniqueCheck(piece.points, (point) => point.name)) {
      errors.push(`${base}.points: duplicate point name "${name}"`);
    }
    const pointIds = new Set(piece.points.map((point) => point.id));
    if (piece.start.pointId !== null && !pointIds.has(piece.start.pointId)) {
      errors.push(`${base}.start.pointId: references missing point "${piece.start.pointId}"`);
    }
    for (const connection of piece.connections) {
      if (connection.toPointId !== null && !pointIds.has(connection.toPointId)) {
        errors.push(`${base}.connections.${connection.id}.toPointId: references missing point "${connection.toPointId}"`);
      }
      for (const targetId of connection.toPointIds ?? []) {
        if (!pointIds.has(targetId)) {
          errors.push(`${base}.connections.${connection.id}.toPointIds: references missing point "${targetId}"`);
        }
      }
    }
    for (const hole of piece.holes) {
      if (hole.kind === "piece") {
        if (hole.pieceId !== null && !pieceIds.has(hole.pieceId)) {
          errors.push(`${base}.holes.${hole.id}.pieceId: references missing piece "${hole.pieceId}"`);
        }
      }
    }
  }
  const noteIds = new Set(project.notes.map((note) => note.id));
  for (const id of uniqueCheck(project.notes, (note) => note.id)) {
    errors.push(`notes: duplicate note id "${id}"`);
  }
  for (const [sheetIndex, sheet] of project.sheets.entries()) {
    for (const [index, instance] of sheet.instances.entries()) {
      if (!pieceIds.has(instance.pieceId)) {
        errors.push(
          `sheets[${sheetIndex}].instances[${index}].pieceId: references missing piece "${instance.pieceId}"`,
        );
      }
    }
    for (const [index, placement] of sheet.notePlacements.entries()) {
      if (!noteIds.has(placement.noteId)) {
        errors.push(
          `sheets[${sheetIndex}].notePlacements[${index}].noteId: references missing note "${placement.noteId}"`,
        );
      }
    }
  }
  for (const id of uniqueCheck(project.sheets, (sheet) => sheet.id)) {
    errors.push(`sheets: duplicate sheet id "${id}"`);
  }
  for (const [rollIndex, roll] of project.rolls.entries()) {
    if (roll.includePieceIds !== null) {
      for (const pieceId of roll.includePieceIds) {
        if (!pieceIds.has(pieceId)) {
          errors.push(`rolls[${rollIndex}].includePieceIds: references missing piece "${pieceId}"`);
        }
      }
    }
    for (const [index, placement] of roll.placements.entries()) {
      if (!pieceIds.has(placement.pieceId)) {
        errors.push(`rolls[${rollIndex}].placements[${index}].pieceId: references missing piece "${placement.pieceId}"`);
      }
    }
  }
  for (const [index, seam] of project.seams.entries()) {
    if (!pieceIds.has(seam.aPieceId)) {
      errors.push(`seams[${index}].aPieceId: references missing piece "${seam.aPieceId}"`);
    }
    if (!pieceIds.has(seam.bPieceId)) {
      errors.push(`seams[${index}].bPieceId: references missing piece "${seam.bPieceId}"`);
    }
  }
  return errors;
}

export type ValidationResult =
  | { ok: true; project: Project }
  | { ok: false; errors: string[] };

function migrateLegacyProject(raw: unknown): unknown {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const record = raw as Record<string, unknown>;
  if (Array.isArray(record.sheets) || !("sheet" in record)) return raw;
  const legacy = record.sheet;
  if (legacy === null || typeof legacy !== "object" || Array.isArray(legacy)) return raw;
  const legacySheet = legacy as Record<string, unknown>;
  const unit: Unit = record.unit === "mm" || record.unit === "in" ? record.unit : "cm";
  const migratedSheet = {
    ...legacySheet,
    id: typeof legacySheet.id === "string" && legacySheet.id ? legacySheet.id : "sheet_1",
    size: legacySheet.size ?? defaultSheetSize(unit),
  };
  const migrated: Record<string, unknown> = { ...record, sheets: [migratedSheet] };
  delete migrated.sheet;
  return migrated;
}

export function validateProject(rawInput: unknown): ValidationResult {
  const raw = migrateLegacyProject(rawInput);
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, errors: ["Project file must contain a JSON object."] };
  }
  const record = raw as Record<string, unknown>;
  if (record.format !== PROJECT_FORMAT) {
    return {
      ok: false,
      errors: [`Unsupported project format ${JSON.stringify(record.format)}; expected "${PROJECT_FORMAT}".`],
    };
  }
  if (record.version !== PROJECT_VERSION) {
    return {
      ok: false,
      errors: [
        `Unsupported project version ${JSON.stringify(record.version)}; this editor supports version ${PROJECT_VERSION}.`,
      ],
    };
  }
  const parsed = projectSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((issue) => {
        const path = issue.path.length ? issue.path.join(".") : "project";
        return `${path}: ${issue.message}`;
      }),
    };
  }
  const project = parsed.data as Project;
  const refErrors = crossReferenceErrors(project);
  if (refErrors.length) return { ok: false, errors: refErrors };
  return { ok: true, project };
}

export function newId(prefix: string): string {
  const random = globalThis.crypto?.randomUUID?.().slice(0, 8) ?? Math.random().toString(36).slice(2, 10);
  return `${prefix}_${random}`;
}

export function defaultSheetSettings(unit: Unit): SheetSettings {
  return {
    margin: Number(mmToUnitExpression(15, unit)),
    gap: Number(mmToUnitExpression(20, unit)),
    showPoints: false,
    showNotches: true,
    notchColor: "#1565c0",
    notchOverhang: Number(mmToUnitExpression(2, unit)),
    showEdgeLabels: false,
    edgeLabelColor: "#0d47a1",
    showLengthTable: false,
    showDarts: true,
    showFoldLines: true,
    showInternalSeams: true,
    internalSeamColor: "#0f766e",
    dartColor: "#6a1b9a",
    calibrationSquare: true,
    stitchColor: "#d32f2f",
    cutColor: "#000000",
    foldColor: "#1565c0",
  };
}

export function createRoll(unit: Unit, index = 1): RollState {
  return {
    id: newId("roll"),
    name: index === 1 ? "Main roll" : `Roll ${index}`,
    width: Number(mmToUnitExpression(1500, unit)),
    spacing: 0,
    allowRotation: true,
    lockGrainline: true,
    includePieceIds: null,
    placements: [],
  };
}

export function createPiece(unit: Unit, name?: string): Project["pieces"][number] {
  void unit;
  const id = newId("piece");
  return {
    id,
    name: name ?? `piece_${Math.floor(Math.random() * 9000 + 1000)}`,
    label: "New piece",
    localVariables: [],
    points: [],
    start: { pointId: null, cornerRadius: "", cornerAllowance: "" },
    connections: [],
    internalSeams: [],
    holes: [],
    operations: [],
    annotations: [],
    settings: {
      joinStyle: "miter",
      miterLimit: "4",
      tolerance: "0.02",
      offsetSide: "left",
      miterUnequalAllowances: false,
    },
    metadata: {
      qty: "",
      quantity: 1,
      onFold: false,
      material: "",
      note: "",
      grainline: "",
    },
  };
}

export function defaultSheetSize(unit: Unit): SheetSize {
  const a4 = presetDimensions("A4", "portrait", unit) ?? { width: 210, height: 297 };
  return {
    mode: "auto",
    preset: "A4",
    orientation: "portrait",
    width: a4.width,
    height: a4.height,
  };
}

export function defaultPrintSettings(unit: Unit) {
  return {
    page: "A4",
    orientation: "portrait" as const,
    overlap: Number(mmToUnitExpression(5, unit)),
    printableMargin: Number(mmToUnitExpression(10, unit)),
  };
}

export function createSheet(unit: Unit, index = 1, title?: string): SheetState {
  return {
    id: newId("sheet"),
    title: title ?? (index === 1 ? "Pattern sheet" : `Sheet ${index}`),
    size: defaultSheetSize(unit),
    settings: defaultSheetSettings(unit),
    print: defaultPrintSettings(unit),
    instances: [],
    notePlacements: [],
  };
}

export function createNote(unit: Unit, title = "New list"): NoteDef {
  return {
    id: newId("note"),
    title,
    items: [{ id: newId("ni"), text: "", checked: false }],
    style: {
      listStyle: "bullets",
      fontSize: Number(mmToUnitExpression(4, unit)),
      width: Number(mmToUnitExpression(80, unit)),
      lineHeight: 1.35,
      color: "#222222",
      showTitle: true,
    },
  };
}

export function createDefaultProject(unit: Unit = "cm"): Project {
  return {
    format: PROJECT_FORMAT,
    version: PROJECT_VERSION,
    name: "Untitled project",
    unit,
    displayUnit: unit,
    variables: [],
    pieces: [createPiece(unit, "piece_1")],
    notes: [],
    sheets: [createSheet(unit, 1, "Pattern sheet")],
    rolls: [createRoll(unit, 1)],
    seams: [],
  };
}
