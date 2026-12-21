export type GridLineKind = "axis" | "major" | "minor";

export interface GridLine {
  pos: number;
  kind: GridLineKind;
}

export interface ScreenGrid {
  x: GridLine[];
  y: GridLine[];
}

const NICE_MULTIPLIERS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000];

/** Build screen-space grid lines for a cartesian world in any linear unit. */
export function buildScreenGrid(options: {
  show: boolean;
  step: number;
  /** Pixels per world unit. */
  zoom: number;
  centerX: number;
  centerY: number;
  stageW: number;
  stageH: number;
  minSpacingPx?: number;
}): ScreenGrid {
  const { show, step: baseStep, zoom, centerX, centerY, stageW, stageH } = options;
  const empty: ScreenGrid = { x: [], y: [] };
  if (!show || !Number.isFinite(baseStep) || baseStep <= 0 || zoom <= 0 || stageW < 1 || stageH < 1) {
    return empty;
  }
  const minSpacing = options.minSpacingPx ?? 9;
  let step = baseStep;
  if (step * zoom < minSpacing) {
    const need = minSpacing / (step * zoom);
    const multiplier = NICE_MULTIPLIERS.find((value) => value >= need) ?? Math.ceil(need);
    step *= multiplier;
  }
  const minX = centerX - stageW / 2 / zoom;
  const maxX = centerX + stageW / 2 / zoom;
  const minY = centerY - stageH / 2 / zoom;
  const maxY = centerY + stageH / 2 / zoom;
  const kindFor = (index: number): GridLineKind => (index === 0 ? "axis" : index % 5 === 0 ? "major" : "minor");
  const x: GridLine[] = [];
  const y: GridLine[] = [];
  const startX = Math.ceil(minX / step);
  const endX = Math.floor(maxX / step);
  for (let index = startX; index <= endX && x.length < 400; index += 1) {
    const pos = stageW / 2 + (index * step - centerX) * zoom;
    if (pos >= -1 && pos <= stageW + 1) x.push({ pos, kind: kindFor(index) });
  }
  const startY = Math.ceil(minY / step);
  const endY = Math.floor(maxY / step);
  for (let index = startY; index <= endY && y.length < 400; index += 1) {
    const pos = stageH / 2 + (index * step - centerY) * zoom;
    if (pos >= -1 && pos <= stageH + 1) y.push({ pos, kind: kindFor(index) });
  }
  return { x, y };
}

export function clampValue(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
