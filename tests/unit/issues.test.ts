import { describe, expect, it } from "vitest";
import { createDefaultProject, createNote } from "../../src/lib/project/schema";
import { createSheetNotePlacement } from "../../src/lib/project/mutations";
import {
  describePath,
  formatIssue,
  formatSchemaError,
  formatWarning,
  translateMessage,
} from "../../src/lib/issues";

function sampleProject() {
  const project = createDefaultProject("cm");
  const piece = project.pieces[0];
  piece.label = "Pocket";
  piece.points.push(
    { id: "p1", name: "1", x: "0", y: "0" },
    { id: "p2", name: "2", x: "10", y: "0" },
  );
  piece.connections.push({
    id: "c1",
    type: "line",
    toPointId: "p2",
    allowance: "1",
    cornerRadius: "",
    cornerAllowance: "",
    sag: "",
    split: "",
    notches: [],
    fold: false,
    folds: [],
    label: "",
  });
  piece.internalSeams = [
    {
      id: "s1",
      label: "Strap line",
      kind: "line",
      nodes: [
        { id: "n1", x: "1", y: "1" },
        { id: "n2", x: "2", y: "2" },
      ],
      bendRadius: "0",
      tension: "0.5",
      sag: "1",
      arcRadius: "",
      arcSide: "left",
      arcLarge: false,
      notches: [],
    },
  ];
  piece.holes.push({
    id: "h1",
    kind: "polygon",
    points: [
      { id: "hp1", x: "2", y: "2" },
      { id: "hp2", x: "4", y: "2" },
      { id: "hp3", x: "4", y: "4" },
    ],
    pieceId: null,
    allowance: "0",
    label: "Window",
    joinStyle: "",
    miterLimit: "",
  });
  const note = createNote("cm", "Packing list");
  project.notes.push(note);
  project.sheets[0].notePlacements.push(createSheetNotePlacement(note.id, 0, 0));
  return { project, piece, note };
}

describe("friendly issue formatting", () => {
  it("maps technical paths to human names", () => {
    const { project, piece } = sampleProject();
    expect(describePath("points[1].x", { project, piece })).toBe("Point 2 · X coordinate");
    expect(describePath("connections[0].allowance", { project, piece })).toBe(
      "Connection #1 A · line → 2 · Allowance",
    );
    expect(describePath("internalSeams[0].nodes[1].y", { project, piece })).toBe(
      "Internal seam “Strap line” · Node 2 · Y coordinate",
    );
    expect(describePath("holes[0].points[2].x", { project, piece })).toBe(
      "Hole “Window” · Point 3 · X coordinate",
    );
    const noteId = project.sheets[0].notePlacements[0].id;
    expect(describePath(`sheet.notePlacements.${noteId}.style.fontSize`, { project, sheet: project.sheets[0] })).toContain(
      "Placed note “Packing list”",
    );
    expect(describePath("sheet.size.width", { project, sheet: project.sheets[0] })).toBe(
      "Sheet size · Width",
    );
  });

  it("translates common errors and suggests typos", () => {
    const translated = translateMessage("invalid expression 'Widht + 1': unknown variable 'Widht'", "points[1].x", {
      pieces: undefined,
    } as never);
    expect(translated.message).toContain("There is no variable called “Widht”.");
    expect(translated.hint).toContain("Check the spelling");

    const { project, piece } = sampleProject();
    project.variables.push({ id: "v", name: "Width", expression: "2" });
    const withSuggestion = formatIssue({ path: "points[1].x", message: "invalid expression 'W': unknown variable 'Widht'" }, { project, piece });
    expect(withSuggestion.location).toBe("Point 2 · X coordinate");
    expect(withSuggestion.hint).toContain("Did you mean “Width”?");

    const circular = translateMessage("Circular point reference: [1].x -> [2].x -> [1].x", "points[0].x", { project, piece });
    expect(circular.message).toContain("depends on itself");
    expect(circular.hint).toContain("break the loop");

    const selfLength = translateMessage(
      "Circular piece length reference: Pocket -> Pocket (a piece cannot use its own length in its outline geometry)",
      "points[1].x",
      { project, piece },
    );
    expect(selfLength.message).toContain("cannot use its own outline length");
    expect(selfLength.hint).toContain("internal seams");
  });

  it("formats warnings and project-file validation errors", () => {
    const overlap = formatWarning("Bounding boxes overlap: Front panel and Back panel");
    expect(overlap.message).toContain("These pieces overlap");
    expect(overlap.hint).toContain("Move them apart");

    const clipped = formatWarning("Pocket: extends outside the fixed sheet and is clipped");
    expect(clipped.location).toBe("Pocket");
    expect(clipped.message).toContain("extends past the edge of the fixed sheet");

    const missing = formatSchemaError('sheets[0].instances[0].pieceId: references missing piece "piece_1"');
    expect(missing.message).toContain("piece “piece_1”");
    expect(missing.rawPath).toContain("instances");
  });

  it("keeps raw technical details available for debugging", () => {
    const { project, piece } = sampleProject();
    const issue = formatIssue({ path: "points[1].x", message: "invalid expression 'W +': syntax error" }, { project, piece });
    expect(issue.rawPath).toBe("points[1].x");
    expect(issue.rawMessage).toContain("syntax error");
    expect(issue.message).toContain("formula is incomplete");
  });
});
