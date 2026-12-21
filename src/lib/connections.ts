import { lettersFor } from "./project/mutations";
import type { ConnectionDef, ConnectionType, PointDef } from "./project/types";

export const CONNECTION_TYPES: { value: ConnectionType; label: string }[] = [
  { value: "line", label: "Line" },
  { value: "parabola", label: "Parabola" },
  { value: "catenary", label: "Catenary" },
  { value: "tangent_arc", label: "Tangent arc" },
  { value: "biarc", label: "Biarc" },
  { value: "close", label: "Close (return to start)" },
];

export function connectionTitle(
  index: number,
  connection: ConnectionDef,
  target: PointDef | null | undefined,
  edgeLetter?: string | null,
): string {
  const letter = edgeLetter || lettersFor(index);
  const targetText = connection.type !== "close" && target ? ` → ${target.name}` : "";
  return `#${index + 1} ${letter} · ${connection.type}${targetText}`;
}
