import { describe, expect, it } from "vitest";
import { createDefaultProject, newId } from "../../src/lib/project/schema";
import {
  createAnnotation,
  createConnection,
  createHole,
  createNotch,
  createOperation,
  createPlacement,
  createSeamCheck,
  createSheetInstance,
  createVariable,
  deletePieceFromProject,
  duplicatePieceDefinition,
  lettersFor,
  nextPointName,
  uniqueCopyName,
  uniquePieceName,
} from "../../src/lib/project/mutations";

describe("project mutations", () => {
  it("generates numeric point names 1, 2, 3... and fills gaps", () => {
    expect(lettersFor(0)).toBe("A");
    expect(lettersFor(25)).toBe("Z");
    expect(lettersFor(26)).toBe("AA");
    expect(lettersFor(27)).toBe("AB");
    expect(nextPointName([])).toBe("1");
    expect(nextPointName([{ id: "1", name: "1", x: "0", y: "0" }])).toBe("2");
    expect(
      nextPointName([
        { id: "1", name: "1", x: "0", y: "0" },
        { id: "2", name: "3", x: "0", y: "0" },
      ]),
    ).toBe("2");
    // Existing letter-named points do not block numeric defaults.
    expect(nextPointName([{ id: "1", name: "A", x: "0", y: "0" }])).toBe("1");
  });

  it("generates unique piece and copy names", () => {
    const project = createDefaultProject("cm");
    project.pieces[0].name = "piece_1";
    expect(uniquePieceName(project)).toBe("piece_2");
    expect(uniquePieceName(project, "panel")).toBe("panel");
    expect(uniqueCopyName(project, "piece_1")).toBe("piece_1_copy");
    project.pieces.push({ ...project.pieces[0], id: newId("piece"), name: "piece_1_copy" });
    expect(uniqueCopyName(project, "piece_1")).toBe("piece_1_copy2");
  });

  it("creates connection defaults per type", () => {
    const line = createConnection("line", "p1");
    expect(line).toMatchObject({ type: "line", toPointId: "p1", allowance: "0", sag: "", split: "", folds: [] });
    expect(createConnection("parabola", "p2").sag).toBe("1");
    expect(createConnection("catenary", "p2").sag).toBe("1");
    expect(createConnection("biarc", "p2").split).toBe("0.5");
    const close = createConnection("close", "p1");
    expect(close.toPointId).toBeNull();
    expect(createConnection("arc", "p1")).toMatchObject({
      type: "arc",
      toPointId: "p1",
      arcSide: "left",
      arcLarge: false,
      toPointIds: [],
    });
    expect(createConnection("polyline", "p1")).toMatchObject({
      type: "polyline",
      toPointIds: ["p1"],
      bendRadius: "0",
    });
    expect(createConnection("spline", "p1")).toMatchObject({
      type: "spline",
      toPointIds: ["p1"],
      tension: "0.5",
    });
    expect(createConnection("arc3", "p1")).toMatchObject({
      type: "arc3",
      toPointIds: ["p1"],
    });
  });

  it("creates all operation kinds with usable defaults", () => {
    expect(createOperation("add_notch", 2)).toMatchObject({ type: "add_notch", edge: 2, mode: "at", value: "0.5" });
    expect(createOperation("add_dart", 1)).toMatchObject({
      type: "add_dart",
      edge: 1,
      apexMode: "depth",
      width: "1",
      depth: "2",
    });
    expect(createOperation("mirror_join")).toMatchObject({ type: "mirror_join", axis: "x", at: "0" });
    expect(createOperation("mirror")).toMatchObject({ type: "mirror", axis: "x", at: "0" });
    expect(createOperation("rotate")).toMatchObject({ type: "rotate", angle: "90", originX: "0", originY: "0" });
    expect(createOperation("translate")).toMatchObject({ type: "translate", dx: "0", dy: "0" });
    expect(createOperation("rename")).toMatchObject({ type: "rename", name: "", label: "" });
  });

  it("creates annotations, notches, holes and placements", () => {
    expect(createAnnotation("cm")).toMatchObject({ text: "Note", size: "0.4", rotation: "0", anchor: "start" });
    expect(createAnnotation("mm").size).toBe("4");
    expect(createNotch("distance")).toMatchObject({ mode: "distance", value: "0" });
    expect(createNotch()).toMatchObject({ mode: "at", value: "0.5" });
    const hole = createHole("cm");
    expect(hole.kind).toBe("polygon");
    expect(hole.points).toHaveLength(4);
    expect(createHole("cm", "piece").points).toEqual([]);
    expect(createVariable()).toMatchObject({ name: "", expression: "" });
    expect(createSheetInstance("p1", 2, 3)).toMatchObject({ pieceId: "p1", x: 2, y: 3, rotation: 0, mirror: false });
    expect(createPlacement("p1", 1, 4)).toMatchObject({ pieceId: "p1", x: 1, y: 4, rotation: 0, mirror: false });
  });

  it("deletePieceFromProject cleans every reference", () => {
    const project = createDefaultProject("cm");
    const first = project.pieces[0];
    first.holes.push(createHole("cm", "piece"));
    first.holes[0].pieceId = first.id;
    const second = { ...duplicatePieceDefinition(first, project), id: "piece_2", name: "piece_2" };
    second.holes[0].pieceId = first.id;
    project.pieces.push(second);
    project.sheets[0].instances.push({ id: "s1", pieceId: first.id, x: 0, y: 0, rotation: 0, mirror: false });
    project.sheets[0].instances.push({ id: "s2", pieceId: second.id, x: 0, y: 0, rotation: 0, mirror: false });
    project.rolls[0].includePieceIds = [first.id, second.id];
    project.rolls[0].placements.push({ id: "rp1", pieceId: first.id, x: 0, y: 0, rotation: 0, mirror: false });
    project.seams.push(createSeamCheck(project, first.id));
    project.seams.push({
      id: "se2",
      aPieceId: second.id,
      aEdge: 0,
      aSeamId: null,
      bPieceId: second.id,
      bEdge: 0,
      bSeamId: null,
      tolerance: "0",
      fraction: "0.5",
    });
    deletePieceFromProject(project, first.id);
    expect(project.pieces.map((piece) => piece.id)).toEqual([second.id]);
    expect(project.sheets[0].instances.map((instance) => instance.id)).toEqual(["s2"]);
    expect(project.rolls[0].placements).toEqual([]);
    expect(project.rolls[0].includePieceIds).toEqual([second.id]);
    expect(project.seams.map((seam) => seam.id)).toEqual(["se2"]);
    expect(second.holes[0].pieceId).toBeNull();
  });
});
