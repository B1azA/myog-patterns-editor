import { describe, expect, it } from "vitest";
import {
  cleanNumber,
  formatArea,
  formatLength,
  formatPercent,
  mmToUnit,
  mmToUnitExpression,
  roundClean,
  unitFactor,
  unitToMm,
} from "../../src/lib/units";

describe("units", () => {
  it("converts between millimetres and project units", () => {
    expect(unitFactor("mm")).toBe(1);
    expect(unitFactor("cm")).toBe(10);
    expect(unitFactor("in")).toBe(25.4);
    expect(mmToUnit(100, "cm")).toBe(10);
    expect(unitToMm(10, "cm")).toBe(100);
    expect(unitToMm(2, "in")).toBeCloseTo(50.8);
    expect(mmToUnitExpression(15, "cm")).toBe("1.5");
    expect(mmToUnitExpression(1500, "cm")).toBe("150");
    expect(mmToUnitExpression(4, "in")).toBe("0.1575");
  });

  it("rounds and formats readouts in the display unit", () => {
    expect(roundClean(-0.00001, 3)).toBe(0);
    expect(roundClean(1.23456, 3)).toBe(1.235);
    expect(cleanNumber(12.5)).toBe("12.5");
    expect(formatLength(100, "cm", 2)).toBe("10.00 cm");
    expect(formatLength(25.4, "in", 2)).toBe("1.00 in");
    expect(formatArea(10000, "cm", 2)).toBe("100.00 cm²");
    expect(formatArea(10000, "mm", 1)).toBe("10000.0 mm²");
    expect(formatArea(645.16, "in", 2)).toBe("1.00 in²");
    expect(formatPercent(0.1234, 1)).toBe("12.3 %");
  });
});
