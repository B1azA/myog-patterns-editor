import { lettersFor, isMultiPointConnection } from "./project/mutations";
import { CONNECTION_TYPE_HINTS } from "./hints";
import type { ConnectionDef, ConnectionType, PointDef } from "./project/types";

const CONNECTION_TYPE_DEFS: { value: ConnectionType; label: string }[] = [
  { value: "line", label: "Line" },
  { value: "parabola", label: "Parabola" },
  { value: "catenary", label: "Catenary" },
  { value: "tangent_arc", label: "Tangent arc" },
  { value: "biarc", label: "Biarc" },
  { value: "arc", label: "Arc (2 points, radius)" },
  { value: "polyline", label: "Polyline (multi-point)" },
  { value: "spline", label: "Spline (through points)" },
  { value: "arc3", label: "Arc through 3 points" },
  { value: "close", label: "Close (return to start)" },
];

export const CONNECTION_TYPES: { value: ConnectionType; label: string; hint: string }[] =
  CONNECTION_TYPE_DEFS.map((option) => ({
    ...option,
    hint: CONNECTION_TYPE_HINTS[option.value] ?? "",
  }));

export function connectionTargetIds(connection: ConnectionDef): string[] {
  if (connection.type === "close") return [];
  if (isMultiPointConnection(connection.type)) {
    const ids = (connection.toPointIds ?? []).filter(Boolean);
    if (ids.length > 0) return ids;
    return connection.toPointId ? [connection.toPointId] : [];
  }
  return connection.toPointId ? [connection.toPointId] : [];
}

export function finalConnectionTargetId(connection: ConnectionDef): string | null {
  const targets = connectionTargetIds(connection);
  return targets.length > 0 ? targets[targets.length - 1] : connection.toPointId;
}

export function connectionTargets(connection: ConnectionDef, points: PointDef[]): PointDef[] {
  const byId = new Map(points.map((point) => [point.id, point]));
  return connectionTargetIds(connection)
    .map((id) => byId.get(id))
    .filter((point): point is PointDef => point !== undefined);
}

export function connectionTitle(
  index: number,
  connection: ConnectionDef,
  points: PointDef[],
  edgeLetter?: string | null,
): string {
  const letter = edgeLetter || lettersFor(index);
  const targets = connectionTargets(connection, points);
  const targetText = connection.type !== "close" && targets.length > 0
    ? ` → ${targets.map((point) => point.name).join(", ")}`
    : "";
  return `#${index + 1} ${letter} · ${connection.type}${targetText}`;
}
