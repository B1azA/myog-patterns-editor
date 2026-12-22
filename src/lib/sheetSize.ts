import type { SheetSize, Unit } from "./project/types";
import { mmToUnit, roundClean } from "./units";

export const PAPER_SIZES_MM: Record<string, [number, number]> = {
  A0: [841, 1189],
  A1: [594, 841],
  A2: [420, 594],
  A3: [297, 420],
  A4: [210, 297],
  A5: [148, 210],
  A6: [105, 148],
  Letter: [215.9, 279.4],
  Legal: [215.9, 355.6],
  Tabloid: [279.4, 431.8],
  Ledger: [431.8, 279.4],
  Executive: [184.15, 266.7],
};

export const SHEET_PRESETS = ["A0", "A1", "A2", "A3", "A4", "A5", "A6", "Letter", "Legal", "Tabloid", "Ledger", "Executive"];

/** Preset paper dimensions converted to the project's base unit. */
export function presetDimensions(
  preset: string,
  orientation: "portrait" | "landscape",
  unit: Unit,
): { width: number; height: number } | null {
  const size = PAPER_SIZES_MM[preset];
  if (!size) return null;
  const [shortSide, longSide] = size;
  const widthMm = orientation === "landscape" ? Math.max(shortSide, longSide) : Math.min(shortSide, longSide);
  const heightMm = orientation === "landscape" ? Math.min(shortSide, longSide) : Math.max(shortSide, longSide);
  return {
    width: roundClean(mmToUnit(widthMm, unit), 4),
    height: roundClean(mmToUnit(heightMm, unit), 4),
  };
}

export function sheetSizeLabel(size: SheetSize, unit: Unit): string {
  if (size.mode === "auto") return "Auto";
  const format = (value: number) => roundClean(value, 2);
  if (size.preset !== "custom") {
    return `${size.preset} ${size.orientation} · ${format(size.width)} × ${format(size.height)} ${unit}`;
  }
  return `Custom · ${format(size.width)} × ${format(size.height)} ${unit}`;
}
