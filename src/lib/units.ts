import type { Unit } from "./project/types";

export const UNIT_OPTIONS: Unit[] = ["mm", "cm", "in"];

export function unitFactor(unit: Unit): number {
  switch (unit) {
    case "mm":
      return 1;
    case "cm":
      return 10;
    case "in":
      return 25.4;
  }
}

export function mmToUnit(mm: number, unit: Unit): number {
  return mm / unitFactor(unit);
}

export function unitToMm(value: number, unit: Unit): number {
  return value * unitFactor(unit);
}

export function roundClean(value: number, digits = 4): number {
  const factor = 10 ** digits;
  const rounded = Math.round(value * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function cleanNumber(value: number, digits = 4): string {
  return String(roundClean(value, digits));
}

export function formatLength(mm: number, unit: Unit, digits = 2): string {
  const value = mmToUnit(mm, unit);
  return `${value.toFixed(digits)} ${unit === "in" ? "in" : unit}`;
}

export function formatArea(mm2: number, unit: Unit, digits = 2): string {
  const value = mmToUnit(mm2, unit) / unitFactor(unit);
  const suffix = unit === "mm" ? "mm²" : unit === "cm" ? "cm²" : "in²";
  return `${value.toFixed(digits)} ${suffix}`;
}

export function formatPercent(value: number, digits = 1): string {
  return `${(value * 100).toFixed(digits)} %`;
}

export function unitLabel(unit: Unit): string {
  return unit === "in" ? "in" : unit;
}

/** Convert a value in millimetres into a compact project-unit expression string. */
export function mmToUnitExpression(mm: number, unit: Unit, digits = 4): string {
  return cleanNumber(mmToUnit(mm, unit), digits);
}
