import { describe, expect, it } from "vitest";
import {
  isValidVariableName,
  renameGlobalVariableReferences,
  renameLocalVariableReferences,
  replaceIdentifier,
} from "../../src/lib/expressionRename";
import { createDefaultProject, validateProject } from "../../src/lib/project/schema";

describe("variable reference renaming", () => {
  it("replaces identifiers without touching functions, substrings, numbers or point refs", () => {
    expect(replaceIdentifier("W + W * width + [W].x + sin(W)", "W", "Width")).toBe(
      "Width + Width * width + [W].x + sin(Width)",
    );
    expect(replaceIdentifier("1e3 + e3 + 1.5", "e3", "e")).toBe("1e3 + e + 1.5");
    expect(replaceIdentifier("min(W, max(W, 2))", "W", "W2")).toBe("min(W2, max(W2, 2))");
    expect(replaceIdentifier("min(W, 2)", "min", "minimum")).toBe("min(W, 2)");
    expect(replaceIdentifier("'W'[1].x + W + [W].x", "W", "Width")).toBe("'W'[1].x + Width + [W].x");
    expect(replaceIdentifier("'W'(1, 2, W) + (W, 2, W) + W", "W", "Width")).toBe(
      "'W'(1, 2, W) + (W, 2, W) + Width",
    );
    expect(replaceIdentifier("max((W, 2, A), W)", "W", "Width")).toBe("max((W, 2, A), Width)");
    expect(replaceIdentifier("'Panel Pocket'[W].y * W", "W", "Width")).toBe(
      "'Panel Pocket'[W].y * Width",
    );
    expect(isValidVariableName("_local1")).toBe(true);
    expect(isValidVariableName("1bad")).toBe(false);
    expect(isValidVariableName("__internal")).toBe(false);
  });

  it("renames a global variable everywhere except shadowed pieces", () => {
    const project = createDefaultProject("cm");
    project.variables.push({ id: "v1", name: "W", expression: "10" });
    project.variables.push({ id: "v2", name: "H", expression: "W * 2" });
    project.sheets[0].instances = [];
    const piece = project.pieces[0];
    piece.points.push(
      { id: "p1", name: "1", x: "0", y: "0" },
      { id: "p2", name: "2", x: "W + 1", y: "H" },
    );
    piece.start.pointId = "p1";
    piece.connections.push(
      {
        id: "c1", type: "line", toPointId: "p2", allowance: "W", cornerRadius: "", cornerAllowance: "",
        sag: "", split: "", notches: [{ id: "n1", mode: "distance", value: "W + 2", label: "" }],
        fold: false, folds: ["W / 2", "1"], label: "",
      },
      {
        id: "c2", type: "close", toPointId: null, allowance: "0", cornerRadius: "", cornerAllowance: "",
        sag: "", split: "", notches: [], fold: false, folds: [], label: "",
      },
    );
    piece.operations.push({
      id: "op1", type: "translate", dx: "W", dy: "H",
    });
    piece.annotations.push({
      id: "a1", text: "W note", x: "W", y: "0", size: "1", rotation: "0", anchor: "start", color: "#000000",
    });
    const shadow = createDefaultProject("cm").pieces[0];
    const shadowCopy = structuredClone(piece);
    shadowCopy.id = "piece_shadow";
    shadowCopy.localVariables.push({ id: "lv1", name: "W", expression: "5" });
    shadowCopy.points[1].x = "W + 1";
    project.pieces.push(shadowCopy);

    renameGlobalVariableReferences(project, "W", "Width");

    expect(project.variables[0].expression).toBe("10");
    expect(project.variables[1].expression).toBe("Width * 2");
    expect(piece.points[1].x).toBe("Width + 1");
    expect(piece.connections[0].allowance).toBe("Width");
    expect(piece.connections[0].notches[0].value).toBe("Width + 2");
    expect(piece.connections[0].folds).toEqual(["Width / 2", "1"]);
    const translate = piece.operations[0];
    expect(translate.type).toBe("translate");
    if (translate.type === "translate") expect(translate.dx).toBe("Width");
    expect(piece.annotations[0]).toMatchObject({ text: "W note", x: "Width" });
    expect(shadowCopy.points[1].x).toBe("W + 1");
    expect(validateProject(project).ok).toBe(true);
  });

  it("renames local variables only inside their piece", () => {
    const project = createDefaultProject("cm");
    project.variables.push({ id: "v1", name: "W", expression: "10" });
    const piece = project.pieces[0];
    piece.localVariables.push({ id: "lv1", name: "pad", expression: "W + 1" });
    piece.points.push(
      { id: "p1", name: "1", x: "pad", y: "0" },
      { id: "p2", name: "2", x: "pad + W", y: "5" },
    );
    renameLocalVariableReferences(piece, "pad", "margin");
    expect(piece.localVariables[0]).toMatchObject({ name: "pad", expression: "W + 1" });
    expect(piece.points[0].x).toBe("margin");
    expect(piece.points[1].x).toBe("margin + W");
    expect(project.variables[0].expression).toBe("10");
  });
});
