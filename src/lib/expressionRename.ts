import type { PieceDef, Project } from "./project/types";

const IDENTIFIER_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const RESERVED_FUNCTIONS = new Set(["min", "max", "abs", "sqrt", "sin", "cos", "tan", "pi"]);

export function isValidVariableName(name: string): boolean {
  return IDENTIFIER_RE.test(name) && !name.startsWith("__");
}

function readQuoted(text: string, start: number): number {
  const quote = text[start];
  let index = start + 1;
  while (index < text.length) {
    const char = text[index];
    if (char === "\\" && index + 1 < text.length) {
      index += 2;
      continue;
    }
    if (char === quote) return index + 1;
    index += 1;
  }
  return text.length;
}

function findMatching(text: string, start: number, opener: string, closer: string): number {
  let depth = 0;
  let index = start;
  while (index < text.length) {
    const char = text[index];
    if (char === "'" || char === '"') {
      index = readQuoted(text, index);
      continue;
    }
    if (char === opener) depth += 1;
    else if (char === closer) {
      depth -= 1;
      if (depth === 0) return index;
    }
    index += 1;
  }
  return text.length - 1;
}

function topLevelArgCount(content: string): number {
  let commas = 0;
  let depth = 0;
  let index = 0;
  while (index < content.length) {
    const char = content[index];
    if (char === "'" || char === '"') {
      index = readQuoted(content, index);
      continue;
    }
    if (char === "(" || char === "[") depth += 1;
    else if (char === ")" || char === "]") depth -= 1;
    if (char === "," && depth === 0) commas += 1;
    index += 1;
  }
  return commas + 1;
}

/** Replace a variable identifier in an expression, skipping point refs, quoted piece names and length calls. */
export function replaceIdentifier(expression: string, oldName: string, newName: string): string {
  if (!expression || !oldName || oldName === newName || RESERVED_FUNCTIONS.has(oldName)) return expression;
  const escaped = oldName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`(?<![A-Za-z0-9_])${escaped}(?![A-Za-z0-9_])`, "g");
  const replaceChunk = (chunk: string) => chunk.replace(pattern, newName);
  let out = "";
  let chunk = "";
  const flush = () => {
    if (chunk) {
      out += replaceChunk(chunk);
      chunk = "";
    }
  };
  let index = 0;
  const length = expression.length;
  while (index < length) {
    const char = expression[index];
    if (char === "'" || char === '"') {
      flush();
      const end = readQuoted(expression, index);
      out += expression.slice(index, end);
      index = end;
      continue;
    }
    if (char === "[") {
      flush();
      const end = findMatching(expression, index, "[", "]");
      out += expression.slice(index, end + 1);
      index = end + 1;
      continue;
    }
    if (char === "(") {
      let prevIndex = index - 1;
      while (prevIndex >= 0 && expression[prevIndex].trim() === "") prevIndex -= 1;
      const prev = prevIndex >= 0 ? expression[prevIndex] : "";
      const canBeCall = !prev || !/[A-Za-z0-9_)\].]/.test(prev);
      if (canBeCall) {
        const end = findMatching(expression, index, "(", ")");
        const content = expression.slice(index + 1, end);
        if (topLevelArgCount(content) === 3) {
          flush();
          out += expression.slice(index, end + 1);
          index = end + 1;
          continue;
        }
      }
    }
    chunk += char;
    index += 1;
  }
  flush();
  return out;
}

function renamePieceReferences(piece: PieceDef, oldName: string, newName: string): void {
  for (const variable of piece.localVariables) {
    variable.expression = replaceIdentifier(variable.expression, oldName, newName);
  }
  for (const point of piece.points) {
    point.x = replaceIdentifier(point.x, oldName, newName);
    point.y = replaceIdentifier(point.y, oldName, newName);
  }
  piece.start.cornerRadius = replaceIdentifier(piece.start.cornerRadius, oldName, newName);
  piece.start.cornerAllowance = replaceIdentifier(piece.start.cornerAllowance, oldName, newName);
  piece.settings.miterLimit = replaceIdentifier(piece.settings.miterLimit, oldName, newName);
  piece.settings.tolerance = replaceIdentifier(piece.settings.tolerance, oldName, newName);
  for (const connection of piece.connections) {
    connection.allowance = replaceIdentifier(connection.allowance, oldName, newName);
    connection.sag = replaceIdentifier(connection.sag, oldName, newName);
    connection.split = replaceIdentifier(connection.split, oldName, newName);
    connection.cornerRadius = replaceIdentifier(connection.cornerRadius, oldName, newName);
    connection.cornerAllowance = replaceIdentifier(connection.cornerAllowance, oldName, newName);
    if (connection.bendRadius !== undefined) connection.bendRadius = replaceIdentifier(connection.bendRadius, oldName, newName);
    if (connection.tension !== undefined) connection.tension = replaceIdentifier(connection.tension, oldName, newName);
    if (connection.arcRadius !== undefined) connection.arcRadius = replaceIdentifier(connection.arcRadius, oldName, newName);
    connection.folds = (connection.folds ?? []).map((fold) => replaceIdentifier(fold, oldName, newName));
    for (const notch of connection.notches) {
      notch.value = replaceIdentifier(notch.value, oldName, newName);
    }
  }
  for (const hole of piece.holes) {
    for (const point of hole.points) {
      point.x = replaceIdentifier(point.x, oldName, newName);
      point.y = replaceIdentifier(point.y, oldName, newName);
    }
    hole.allowance = replaceIdentifier(hole.allowance, oldName, newName);
    hole.miterLimit = replaceIdentifier(hole.miterLimit, oldName, newName);
  }
  for (const operation of piece.operations) {
    switch (operation.type) {
      case "add_notch":
        operation.value = replaceIdentifier(operation.value, oldName, newName);
        break;
      case "add_dart":
        operation.value = replaceIdentifier(operation.value, oldName, newName);
        operation.width = replaceIdentifier(operation.width, oldName, newName);
        operation.depth = replaceIdentifier(operation.depth, oldName, newName);
        operation.apexX = replaceIdentifier(operation.apexX, oldName, newName);
        operation.apexY = replaceIdentifier(operation.apexY, oldName, newName);
        break;
      case "mirror_join":
      case "mirror":
        operation.at = replaceIdentifier(operation.at, oldName, newName);
        break;
      case "rotate":
        operation.angle = replaceIdentifier(operation.angle, oldName, newName);
        operation.originX = replaceIdentifier(operation.originX, oldName, newName);
        operation.originY = replaceIdentifier(operation.originY, oldName, newName);
        break;
      case "translate":
        operation.dx = replaceIdentifier(operation.dx, oldName, newName);
        operation.dy = replaceIdentifier(operation.dy, oldName, newName);
        break;
      case "rename":
        break;
    }
  }
  for (const annotation of piece.annotations) {
    annotation.x = replaceIdentifier(annotation.x, oldName, newName);
    annotation.y = replaceIdentifier(annotation.y, oldName, newName);
    annotation.size = replaceIdentifier(annotation.size, oldName, newName);
    annotation.rotation = replaceIdentifier(annotation.rotation, oldName, newName);
  }
  for (const seam of piece.internalSeams ?? []) {
    for (const node of seam.nodes) {
      node.x = replaceIdentifier(node.x, oldName, newName);
      node.y = replaceIdentifier(node.y, oldName, newName);
    }
    seam.bendRadius = replaceIdentifier(seam.bendRadius, oldName, newName);
    seam.tension = replaceIdentifier(seam.tension, oldName, newName);
    seam.sag = replaceIdentifier(seam.sag, oldName, newName);
    seam.arcRadius = replaceIdentifier(seam.arcRadius, oldName, newName);
    for (const notch of seam.notches) {
      notch.value = replaceIdentifier(notch.value, oldName, newName);
    }
  }
}

export function renameGlobalVariableReferences(project: Project, oldName: string, newName: string): void {
  if (!isValidVariableName(oldName) || !isValidVariableName(newName) || oldName === newName) return;
  for (const variable of project.variables) {
    variable.expression = replaceIdentifier(variable.expression, oldName, newName);
  }
  for (const piece of project.pieces) {
    // A local variable with the old name shadows the global inside this piece.
    if (piece.localVariables.some((variable) => variable.name === oldName)) continue;
    renamePieceReferences(piece, oldName, newName);
  }
  for (const seam of project.seams) {
    seam.tolerance = replaceIdentifier(seam.tolerance, oldName, newName);
    seam.fraction = replaceIdentifier(seam.fraction, oldName, newName);
  }
}

export function renameLocalVariableReferences(piece: PieceDef, oldName: string, newName: string): void {
  if (!isValidVariableName(oldName) || !isValidVariableName(newName) || oldName === newName) return;
  renamePieceReferences(piece, oldName, newName);
}

