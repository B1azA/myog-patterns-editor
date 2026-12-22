import { describe, expect, it } from "vitest";
import {
  createDefaultProject,
  createPiece,
  crossReferenceErrors,
  newId,
  validateProject,
} from "../../src/lib/project/schema";
import { PROJECT_FORMAT, PROJECT_VERSION, type Project } from "../../src/lib/project/types";
import { createHole, createPoint, duplicatePieceDefinition } from "../../src/lib/project/mutations";

function validProject(): Project {
  const project = createDefaultProject("cm");
  const piece = project.pieces[0];
  project.variables.push({ id: "v1", name: "W", expression: "10" });
  piece.points.push(
    { id: "pA", name: "A", x: "0", y: "0" },
    { id: "pB", name: "B", x: "W", y: "0" },
    { id: "pC", name: "C", x: "W", y: "5" },
  );
  piece.start.pointId = "pA";
  piece.connections.push(
    {
      id: "c1",
      type: "line",
      toPointId: "pB",
      allowance: "1",
      cornerRadius: "",
      cornerAllowance: "",
      sag: "",
      split: "",
      notches: [],
      fold: false,
      folds: [],
      label: "",
    },
    {
      id: "c2",
      type: "line",
      toPointId: "pC",
      allowance: "1",
      cornerRadius: "",
      cornerAllowance: "",
      sag: "",
      split: "",
      notches: [],
      fold: false,
      folds: [],
      label: "",
    },
    {
      id: "c3",
      type: "close",
      toPointId: null,
      allowance: "1",
      cornerRadius: "",
      cornerAllowance: "",
      sag: "",
      split: "",
      notches: [],
      fold: false,
      folds: [],
      label: "",
    },
  );
  piece.holes.push({
    id: "h1",
    kind: "polygon",
    points: [
      { id: "q1", x: "2", y: "1" },
      { id: "q2", x: "4", y: "1" },
      { id: "q3", x: "4", y: "2" },
    ],
    pieceId: null,
    allowance: "0",
    label: "window",
    joinStyle: "",
    miterLimit: "",
  });
  project.sheets[0].instances.push({ id: "s1", pieceId: piece.id, x: 1, y: 1, rotation: 0, mirror: false });
  project.rolls[0].placements.push({ id: "rp1", pieceId: piece.id, x: 0, y: 0, rotation: 0, mirror: false });
  project.seams.push({ id: "se1", aPieceId: piece.id, aEdge: 0, aSeamId: null, bPieceId: piece.id, bEdge: 1, bSeamId: null, tolerance: "0", fraction: "0.5" });
  return project;
}

describe("project schema and validation", () => {
  it("validates the default and a populated project", () => {
    const defaultResult = validateProject(createDefaultProject("mm"));
    expect(defaultResult.ok).toBe(true);
    if (!defaultResult.ok) return;
    expect(defaultResult.project.unit).toBe("mm");
    expect(defaultResult.project.sheets[0].settings.margin).toBe(15);
    expect(defaultResult.project.rolls[0].width).toBe(1500);

    const populated = validProject();
    const result = validateProject(populated);
    expect(result.ok).toBe(true);
    expect(crossReferenceErrors(populated)).toEqual([]);
  });

  it("defaults hem folds and sheet fold visibility and migrates legacy single-sheet projects", () => {
    const raw = JSON.parse(JSON.stringify(validProject()));
    delete raw.pieces[0].connections[0].folds;
    delete raw.pieces[0].internalSeams;
    delete raw.pieces[0].settings.miterUnequalAllowances;
    delete raw.seams[0].aSeamId;
    delete raw.seams[0].bSeamId;
    const legacySheet = raw.sheets[0];
    delete legacySheet.id;
    delete legacySheet.size;
    delete legacySheet.settings.showFoldLines;
    delete legacySheet.settings.showInternalSeams;
    raw.sheet = legacySheet;
    delete raw.sheets;
    const result = validateProject(raw);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.project.pieces[0].connections[0].folds).toEqual([]);
    expect(result.project.pieces[0].internalSeams).toEqual([]);
    const migrated = result.project.sheets[0];
    expect(migrated.id).toBe("sheet_1");
    expect(migrated.size.mode).toBe("auto");
    expect(migrated.settings.showFoldLines).toBe(true);
    expect(migrated.settings.showInternalSeams).toBe(true);
    expect(migrated.settings.internalSeamColor).toBe("#0f766e");
    expect(result.project.pieces[0].settings.miterUnequalAllowances).toBe(false);
    expect(result.project.seams[0].aSeamId).toBeNull();
    expect(result.project.seams[0].bSeamId).toBeNull();
  });

  it("validates multiple sheets and fixed/custom sheet sizes", () => {
    const project = validProject();
    const second = structuredClone(project.sheets[0]);
    second.id = "sheet_2";
    second.title = "Second sheet";
    second.size = { mode: "fixed", preset: "Letter", orientation: "landscape", width: 27.94, height: 21.59 };
    project.sheets.push(second);
    const result = validateProject(JSON.parse(JSON.stringify(project)));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.project.sheets).toHaveLength(2);
    expect(result.project.sheets[1].size.mode).toBe("fixed");
    expect(result.project.sheets[1].title).toBe("Second sheet");

    const badWidth = structuredClone(project) as unknown as Record<string, any>;
    badWidth.sheets[0].size.width = 0;
    const invalidWidth = validateProject(badWidth);
    expect(invalidWidth.ok).toBe(false);
    if (!invalidWidth.ok) {
      expect(invalidWidth.errors.some((error) => error.includes("sheets.0.size.width"))).toBe(true);
    }
    const duplicateId = structuredClone(project);
    duplicateId.sheets[1].id = duplicateId.sheets[0].id;
    const invalidId = validateProject(duplicateId);
    expect(invalidId.ok).toBe(false);
    if (!invalidId.ok) {
      expect(invalidId.errors.some((error) => error.includes("duplicate sheet id"))).toBe(true);
    }
  });

  it("preserves hem fold expressions through JSON round-trip", () => {
    const project = validProject();
    project.pieces[0].connections[0].folds = ["hem", "1"];
    const raw = JSON.parse(JSON.stringify(project));
    const result = validateProject(raw);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.project.pieces[0].connections[0].folds).toEqual(["hem", "1"]);
  });

  it("round-trips through JSON", () => {
    const project = validProject();
    const text = JSON.stringify(project, null, 2);
    const parsed = validateProject(JSON.parse(text));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.project).toEqual(project);
  });

  it("reports wrong format and version clearly", () => {
    const wrongFormat = validateProject({ format: "something", version: 1 });
    expect(wrongFormat.ok).toBe(false);
    if (!wrongFormat.ok) expect(wrongFormat.errors[0]).toMatch(/Unsupported project format/);

    const newer = validateProject({ ...createDefaultProject("cm"), version: PROJECT_VERSION + 1 });
    expect(newer.ok).toBe(false);
    if (!newer.ok) expect(newer.errors[0]).toMatch(/Unsupported project version 2/);

    const notObject = validateProject([]);
    expect(notObject.ok).toBe(false);
    const badJson = validateProject(null);
    expect(badJson.ok).toBe(false);
  });

  it("reports zod fields with paths and strict unknown keys", () => {
    const project = validProject() as unknown as Record<string, any>;
    project.extra = true;
    project.sheets[0].settings.margin = -1;
    project.pieces[0].metadata.quantity = 0;
    const result = validateProject(project);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.some((error) => error.includes("extra"))).toBe(true);
      expect(result.errors.some((error) => error.startsWith("sheets.0.settings.margin"))).toBe(true);
      expect(result.errors.some((error) => error.startsWith("pieces.0.metadata.quantity"))).toBe(true);
    }
  });

  it("finds missing references and duplicates across the project", () => {
    const project = validProject();
    project.variables.push({ id: "v2", name: "W", expression: "1" });
    project.variables.push({ id: "v3", name: "1bad", expression: "1" });
    project.pieces[0].points[1].name = "A";
    project.pieces[0].start.pointId = "missing";
    project.pieces[0].connections[0].toPointId = "nope";
    project.pieces[0].holes[0].kind = "piece";
    project.pieces[0].holes[0].pieceId = "ghost";
    project.sheets[0].instances[0].pieceId = "missing";
    project.rolls[0].includePieceIds = ["missing"];
    project.rolls[0].placements[0].pieceId = "missing";
    project.seams[0].bPieceId = "missing";
    const errors = crossReferenceErrors(project);
    const joined = errors.join("\n");
    expect(joined).toMatch(/duplicate variable name "W"/);
    expect(joined).toMatch(/1bad" is not a valid variable name/);
    expect(joined).toMatch(/duplicate point name "A"/);
    expect(joined).toMatch(/start\.pointId: references missing point "missing"/);
    expect(joined).toMatch(/connections\.c1\.toPointId: references missing point "nope"/);
    expect(joined).toMatch(/holes\.h1\.pieceId: references missing piece "ghost"/);
    expect(joined).toMatch(/sheets\[0\]\.instances\[0\]\.pieceId/);
    expect(joined).toMatch(/rolls\[0\]\.includePieceIds/);
    expect(joined).toMatch(/rolls\[0\]\.placements\[0\]\.pieceId/);
    expect(joined).toMatch(/seams\[0\]\.bPieceId/);
  });

  it("allows negative sheet coordinates but rejects invalid numeric fields", () => {
    const project = createDefaultProject("cm");
    expect(validateProject(project).ok).toBe(true);
    project.sheets[0].instances.push({ id: "s", pieceId: project.pieces[0].id, x: -1, y: -2, rotation: 0, mirror: false });
    expect(validateProject(project).ok).toBe(true);
    project.sheets[0].instances[0].x = Number.NaN;
    project.rolls[0].width = 0;
    project.rolls[0].placements.push({ id: "rp", pieceId: project.pieces[0].id, x: -1, y: 0, rotation: 0, mirror: false });
    const result = validateProject(project);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.some((error) => error.includes("sheets.0.instances.0.x"))).toBe(true);
      expect(result.errors.some((error) => error.includes("rolls.0.width"))).toBe(true);
      expect(result.errors.some((error) => error.includes("rolls.0.placements.0.x"))).toBe(true);
    }
  });

  it("generates unique ids and unique point names", () => {
    expect(newId("x")).toMatch(/^x_[a-z0-9-]+$/);
    expect(newId("x")).not.toBe(newId("x"));
    const piece = createPiece("cm");
    piece.points.push(createPoint(piece, "0", "0"));
    piece.points.push(createPoint(piece, "1", "0"));
    expect(piece.points.map((point) => point.name)).toEqual(["1", "2"]);
    piece.points.push({ id: "z", name: "1", x: "2", y: "0" });
    expect(createPoint(piece, "3", "0").name).toBe("3");
  });

  it("defaults sheet and roll numbers to the chosen project unit", () => {
    const mm = createDefaultProject("mm");
    expect(mm.sheets[0].settings.margin).toBe(15);
    expect(mm.sheets[0].settings.gap).toBe(20);
    expect(mm.sheets[0].print.overlap).toBe(5);
    expect(mm.rolls[0].width).toBe(1500);
    const inches = createDefaultProject("in");
    expect(inches.sheets[0].settings.margin).toBeCloseTo(15 / 25.4, 4);
    expect(inches.sheets[0].settings.margin).toBeCloseTo(15 / 25.4, 4);
    expect(inches.rolls[0].width).toBeCloseTo(1500 / 25.4, 4);
    const hole = createHole("cm", "polygon");
    expect(hole.points[0].x).toBe("-0.5");
  });

  it("duplicate definitions get fresh ids and do not mutate the source", () => {
    const project = validProject();
    const source = project.pieces[0];
    const before = structuredClone(source);
    const copy = duplicatePieceDefinition(source, project);
    expect(source).toEqual(before);
    expect(copy.id).not.toBe(source.id);
    expect(copy.name).toBe("piece_1_copy");
    expect(copy.label).toBe("New piece copy");
    const sourcePointIds = new Set(source.points.map((point) => point.id));
    const copyPointIds = copy.points.map((point) => point.id);
    expect(copyPointIds.every((id) => !sourcePointIds.has(id))).toBe(true);
    expect(copy.start.pointId).toBe(copy.points[0].id);
    expect(copy.connections[0].toPointId).toBe(copy.points[1].id);
    expect(copy.connections[2].toPointId).toBeNull();
    expect(copy.connections.every((connection) => !source.connections.some((item) => item.id === connection.id))).toBe(true);
    expect(copy.holes[0].id).not.toBe(source.holes[0].id);
    expect(copy.operations).toEqual([]);
    const added = { ...project, pieces: [...project.pieces, copy] };
    expect(crossReferenceErrors(added)).toEqual([]);
  });
});
